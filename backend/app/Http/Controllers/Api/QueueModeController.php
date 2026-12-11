<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Device;
use App\Models\DeviceLog;
use App\Models\MikrotikQueueMode;
use App\Models\MikrotikQueueModeItem;
use App\Services\AuditNotificationService;
use App\Services\DeviceCredentialService;
use App\Services\MikrotikQueueService;
use App\Services\MikrotikService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class QueueModeController extends Controller
{
    public const ALLOWED_COLORS = ['indigo', 'emerald', 'amber', 'rose', 'sky', 'violet', 'slate'];

    public function __construct(
        private readonly DeviceCredentialService $credService,
        private readonly MikrotikQueueService    $queueService,
    ) {}

    /**
     * GET /api/queue-modes?device_id=X
     * List queue modes (all or filtered by MikroTik device).
     */
    public function index(Request $request): JsonResponse
    {
        $query = MikrotikQueueMode::with([
                'device:id,name,ip_address,vendor,status',
                'appliedBy:id,name',
            ])
            ->withCount('items')
            ->orderByDesc('is_active')
            ->orderBy('name');

        if ($request->filled('device_id')) {
            $query->where('device_id', (int)$request->query('device_id'));
        }

        return response()->json([
            'modes' => $query->get(),
        ]);
    }

    /**
     * GET /api/queue-modes/{mode}
     * Show a single queue mode with all configured queue items.
     */
    public function show(MikrotikQueueMode $mode): JsonResponse
    {
        $mode->load([
            'device:id,name,ip_address,vendor,status',
            'appliedBy:id,name',
            'items',
        ]);

        return response()->json([
            'mode' => $mode,
        ]);
    }

    /**
     * POST /api/queue-modes
     * Create a new queue mode and its queue items.
     */
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'device_id'               => ['required', 'integer', 'exists:devices,id'],
            'name'                    => [
                'required',
                'string',
                'max:100',
                Rule::unique('mikrotik_queue_modes', 'name')->where('device_id', $request->input('device_id')),
            ],
            'description'             => ['nullable', 'string', 'max:500'],
            'color'                   => ['nullable', 'string', Rule::in(self::ALLOWED_COLORS)],
            'items'                   => ['required', 'array', 'min:1'],
            'items.*.queue_type'      => ['required', Rule::in(['tree', 'simple'])],
            'items.*.queue_name'      => ['required', 'string', 'max:150'],
            'items.*.parent_or_target'=> ['nullable', 'string', 'max:150'],
            'items.*.priority'        => ['required', 'string', 'max:16'],
            'items.*.limit_at'        => ['required', 'string', 'max:50'],
            'items.*.max_limit'       => ['required', 'string', 'max:50'],
        ]);

        $device = Device::findOrFail($validated['device_id']);
        if ($device->vendor !== 'mikrotik') {
            return response()->json([
                'message' => 'Mode queue hanya dapat dibuat untuk perangkat MikroTik.',
            ], 422);
        }

        $mode = DB::transaction(function () use ($validated) {
            $mode = MikrotikQueueMode::create([
                'device_id'   => $validated['device_id'],
                'name'        => trim($validated['name']),
                'description' => $validated['description'] ?? null,
                'color'       => $validated['color'] ?? 'indigo',
                'is_active'   => false,
            ]);

            $this->syncModeItems($mode, $validated['items']);
            return $mode;
        });

        $mode->load(['device:id,name,ip_address,vendor,status', 'appliedBy:id,name', 'items']);
        $mode->loadCount('items');

        AuditNotificationService::notify(
            $request->user(),
            'MikroTik Queue Mode',
            'Buat Profil Mode Queue Baru',
            "{$device->name} ({$device->ip_address})",
            "Mode '{$mode->name}' dibuat ({$mode->items_count} item queue).",
            '🎛️'
        );

        return response()->json([
            'message' => "Mode '{$mode->name}' berhasil dibuat.",
            'mode'    => $mode,
        ], 201);
    }

    /**
     * PUT /api/queue-modes/{mode}
     * Update an existing queue mode and its queue items.
     */
    public function update(Request $request, MikrotikQueueMode $mode): JsonResponse
    {
        $validated = $request->validate([
            'name'                    => [
                'required',
                'string',
                'max:100',
                Rule::unique('mikrotik_queue_modes', 'name')
                    ->where('device_id', $mode->device_id)
                    ->ignore($mode->id),
            ],
            'description'             => ['nullable', 'string', 'max:500'],
            'color'                   => ['nullable', 'string', Rule::in(self::ALLOWED_COLORS)],
            'items'                   => ['required', 'array', 'min:1'],
            'items.*.queue_type'      => ['required', Rule::in(['tree', 'simple'])],
            'items.*.queue_name'      => ['required', 'string', 'max:150'],
            'items.*.parent_or_target'=> ['nullable', 'string', 'max:150'],
            'items.*.priority'        => ['required', 'string', 'max:16'],
            'items.*.limit_at'        => ['required', 'string', 'max:50'],
            'items.*.max_limit'       => ['required', 'string', 'max:50'],
        ]);

        DB::transaction(function () use ($mode, $validated) {
            $mode->update([
                'name'        => trim($validated['name']),
                'description' => $validated['description'] ?? null,
                'color'       => $validated['color'] ?? $mode->color,
            ]);

            $this->syncModeItems($mode, $validated['items']);
        });

        $mode->load(['device:id,name,ip_address,vendor,status', 'appliedBy:id,name', 'items']);
        $mode->loadCount('items');

        AuditNotificationService::notify(
            $request->user(),
            'MikroTik Queue Mode',
            'Edit Profil Mode Queue',
            "{$mode->device?->name} ({$mode->device?->ip_address})",
            "Mode '{$mode->name}' diperbarui ({$mode->items_count} item queue).",
            '✏️'
        );

        return response()->json([
            'message' => "Mode '{$mode->name}' berhasil diperbarui.",
            'mode'    => $mode,
        ]);
    }

    /**
     * DELETE /api/queue-modes/{mode}
     */
    public function destroy(Request $request, MikrotikQueueMode $mode): JsonResponse
    {
        $mode->loadMissing('device:id,name,ip_address');
        $name   = $mode->name;
        $target = $mode->device ? "{$mode->device->name} ({$mode->device->ip_address})" : null;
        $mode->delete();

        AuditNotificationService::notify(
            $request->user(),
            'MikroTik Queue Mode',
            'Hapus Profil Mode Queue',
            $target,
            "Mode '{$name}' dihapus.",
            '🗑️'
        );

        return response()->json([
            'message' => "Mode '{$name}' berhasil dihapus.",
        ]);
    }

    /**
     * POST /api/queue-modes/{mode}/duplicate
     * Clone an existing mode and all its queue items into a new mode on the same router.
     */
    public function duplicate(Request $request, MikrotikQueueMode $mode): JsonResponse
    {
        $mode->load('items');

        $baseName = trim((string)$request->input('name', $mode->name . ' (Copy)'));
        $candidate = $baseName;
        $suffix = 2;
        while (MikrotikQueueMode::where('device_id', $mode->device_id)->where('name', $candidate)->exists()) {
            $candidate = "{$baseName} {$suffix}";
            $suffix++;
        }

        $clone = DB::transaction(function () use ($mode, $candidate) {
            $newMode = MikrotikQueueMode::create([
                'device_id'   => $mode->device_id,
                'name'        => $candidate,
                'description' => $mode->description,
                'color'       => $mode->color,
                'is_active'   => false,
            ]);

            $now = now();
            $rows = $mode->items->map(fn ($item) => [
                'queue_mode_id'    => $newMode->id,
                'queue_type'       => $item->queue_type,
                'queue_name'       => $item->queue_name,
                'parent_or_target' => $item->parent_or_target,
                'priority'         => $item->priority,
                'limit_at'         => $item->limit_at,
                'max_limit'        => $item->max_limit,
                'created_at'       => $now,
                'updated_at'       => $now,
            ])->all();

            if (!empty($rows)) {
                MikrotikQueueModeItem::insert($rows);
            }

            return $newMode;
        });

        $clone->load(['device:id,name,ip_address,vendor,status', 'appliedBy:id,name', 'items']);
        $clone->loadCount('items');

        AuditNotificationService::notify(
            $request->user(),
            'MikroTik Queue Mode',
            'Duplikasi Profil Mode Queue',
            "{$clone->device?->name} ({$clone->device?->ip_address})",
            "Mode '{$mode->name}' diduplikasi menjadi '{$clone->name}'.",
            '📋'
        );

        return response()->json([
            'message' => "Mode berhasil diduplikat menjadi '{$clone->name}'.",
            'mode'    => $clone,
        ], 201);
    }

    /**
     * GET /api/devices/{device}/queue-modes/sync-live
     * Fetch live Queue Tree & Simple Queue entries from the MikroTik router
     * with normalized priority, limit-at, and max-limit values to populate the CRUD editor.
     */
    public function syncLive(Device $device): JsonResponse
    {
        $guard = $this->validateMikrotikDevice($device);
        if ($guard instanceof JsonResponse) {
            return $guard;
        }
        $creds = $guard;

        $service = new MikrotikService($device->ip_address, $creds['api_port'], 8);
        try {
            $service->connect($creds['api_user'], $creds['api_pass']);
            $rawTrees  = $service->getQueueTrees();
            $rawSimple = $service->getSimpleQueues();
            $service->disconnect();

            $threshold = $this->queueService->getThreshold();
            $parsedTrees  = $this->queueService->parseQueueTrees($rawTrees, $threshold);
            $parsedSimple = $this->queueService->parseSimpleQueues($rawSimple, $threshold);

            $items = [];

            foreach ($parsedTrees as $t) {
                $items[] = [
                    'queue_type'       => 'tree',
                    'queue_name'       => $t['name'],
                    'parent_or_target' => $t['parent'] ?? 'global',
                    'priority'         => $t['priority'] ?? '8',
                    'limit_at'         => $t['limit_at_routeros'] ?? '0',
                    'max_limit'        => $t['max_limit_routeros'] ?? '0',
                    'disabled'         => $t['disabled'] ?? false,
                    'comment'          => $t['comment'] ?? '',
                ];
            }

            foreach ($parsedSimple as $q) {
                $items[] = [
                    'queue_type'       => 'simple',
                    'queue_name'       => $q['name'],
                    'parent_or_target' => $q['target'] ?? '',
                    'priority'         => $q['priority'] ?? '8/8',
                    'limit_at'         => $q['limit_at_routeros'] ?? '0/0',
                    'max_limit'        => $q['max_limit_routeros'] ?? '0/0',
                    'disabled'         => $q['disabled'] ?? false,
                    'comment'          => $q['comment'] ?? '',
                ];
            }

            return response()->json([
                'device_id'    => $device->id,
                'device_name'  => $device->name,
                'tree_count'   => count($parsedTrees),
                'simple_count' => count($parsedSimple),
                'items'        => $items,
                'synced_at'    => now()->setTimezone('Asia/Jakarta')->toIso8601String(),
            ]);
        } catch (\Throwable $e) {
            $service->disconnect();
            return response()->json([
                'error'   => 'Gagal menarik daftar queue dari router MikroTik.',
                'details' => $e->getMessage(),
            ], 503);
        }
    }

    /**
     * GET /api/devices/{device}/queue-modes/{mode}/preview
     * Compare live MikroTik router queue settings vs target mode items (Before -> After diff).
     */
    public function preview(Device $device, MikrotikQueueMode $mode): JsonResponse
    {
        if ((int)$mode->device_id !== (int)$device->id) {
            return response()->json(['error' => 'Mode tidak termasuk pada perangkat ini.'], 422);
        }

        $guard = $this->validateMikrotikDevice($device);
        if ($guard instanceof JsonResponse) {
            return $guard;
        }
        $creds = $guard;

        $mode->load('items');
        $service = new MikrotikService($device->ip_address, $creds['api_port'], 8);

        try {
            $service->connect($creds['api_user'], $creds['api_pass']);
            $liveMap = $this->fetchLiveQueueMap($service);
            $service->disconnect();

            $diffs = [];
            $willChange = 0;
            $unchanged  = 0;
            $missing    = 0;

            foreach ($mode->items as $item) {
                $key  = $item->queue_type . ':' . $item->queue_name;
                $live = $liveMap[$key] ?? null;

                $afterPriority = $this->queueService->normalizePriorityInput($item->priority, $item->queue_type);
                $afterLimitAt  = $this->queueService->normalizeRouterOsRateInput($item->limit_at, $item->queue_type);
                $afterMaxLimit = $this->queueService->normalizeRouterOsRateInput($item->max_limit, $item->queue_type);

                if (!$live) {
                    $missing++;
                    $diffs[] = [
                        'queue_type'       => $item->queue_type,
                        'queue_name'       => $item->queue_name,
                        'parent_or_target' => $item->parent_or_target,
                        'status'           => 'missing',
                        'before'           => null,
                        'after'            => [
                            'priority'  => $afterPriority,
                            'limit_at'  => $afterLimitAt,
                            'max_limit' => $afterMaxLimit,
                        ],
                        'changes'          => [
                            'priority'  => false,
                            'limit_at'  => false,
                            'max_limit' => false,
                        ],
                    ];
                    continue;
                }

                $priorityChanged = $live['priority'] !== $afterPriority;
                $limitAtChanged  = $this->queueService->normalizeRateForCompare($live['limit_at'], $item->queue_type)
                                !== $this->queueService->normalizeRateForCompare($afterLimitAt, $item->queue_type);
                $maxLimitChanged = $this->queueService->normalizeRateForCompare($live['max_limit'], $item->queue_type)
                                !== $this->queueService->normalizeRateForCompare($afterMaxLimit, $item->queue_type);

                $isChanged = $priorityChanged || $limitAtChanged || $maxLimitChanged;
                if ($isChanged) {
                    $willChange++;
                } else {
                    $unchanged++;
                }

                $diffs[] = [
                    'queue_type'       => $item->queue_type,
                    'queue_name'       => $item->queue_name,
                    'parent_or_target' => $live['parent_or_target'] ?: $item->parent_or_target,
                    'status'           => $isChanged ? 'changed' : 'unchanged',
                    'before'           => [
                        'priority'  => $live['priority'],
                        'limit_at'  => $live['limit_at'],
                        'max_limit' => $live['max_limit'],
                    ],
                    'after'            => [
                        'priority'  => $afterPriority,
                        'limit_at'  => $afterLimitAt,
                        'max_limit' => $afterMaxLimit,
                    ],
                    'changes'          => [
                        'priority'  => $priorityChanged,
                        'limit_at'  => $limitAtChanged,
                        'max_limit' => $maxLimitChanged,
                    ],
                ];
            }

            $activeMode = MikrotikQueueMode::where('device_id', $device->id)
                ->where('is_active', true)
                ->first(['id', 'name', 'color']);

            return response()->json([
                'device'      => [
                    'id'         => $device->id,
                    'name'       => $device->name,
                    'ip_address' => $device->ip_address,
                ],
                'active_mode' => $activeMode,
                'mode'        => [
                    'id'          => $mode->id,
                    'name'        => $mode->name,
                    'description' => $mode->description,
                    'color'       => $mode->color,
                ],
                'summary'     => [
                    'total_items'       => count($diffs),
                    'will_change'       => $willChange,
                    'unchanged'         => $unchanged,
                    'missing_on_router' => $missing,
                ],
                'diffs'       => $diffs,
                'checked_at'  => now()->setTimezone('Asia/Jakarta')->toIso8601String(),
            ]);
        } catch (\Throwable $e) {
            $service->disconnect();
            return response()->json([
                'error'   => 'Gagal memuat perbandingan live dari router MikroTik.',
                'details' => $e->getMessage(),
            ], 503);
        }
    }

    /**
     * POST /api/devices/{device}/queue-modes/{mode}/apply
     * Apply all matching queue priority, limit-at, and max-limit settings to MikroTik,
     * mark active mode, record audit log, and dispatch Telegram notification.
     */
    public function apply(Request $request, Device $device, MikrotikQueueMode $mode): JsonResponse
    {
        if ((int)$mode->device_id !== (int)$device->id) {
            return response()->json(['error' => 'Mode tidak termasuk pada perangkat ini.'], 422);
        }

        $guard = $this->validateMikrotikDevice($device);
        if ($guard instanceof JsonResponse) {
            return $guard;
        }
        $creds = $guard;

        $mode->load('items');
        $previousMode = MikrotikQueueMode::where('device_id', $device->id)
            ->where('is_active', true)
            ->first();

        $service = new MikrotikService($device->ip_address, $creds['api_port'], 10);

        $updatedNames   = [];
        $unchangedNames = [];
        $missingNames   = [];
        $failedItems    = [];

        try {
            $service->connect($creds['api_user'], $creds['api_pass']);
            $liveMap = $this->fetchLiveQueueMap($service);

            foreach ($mode->items as $item) {
                $key  = $item->queue_type . ':' . $item->queue_name;
                $live = $liveMap[$key] ?? null;

                if (!$live || empty($live['id'])) {
                    $missingNames[] = $item->queue_name;
                    continue;
                }

                $targetPriority = $this->queueService->normalizePriorityInput($item->priority, $item->queue_type);
                $targetLimitAt  = $this->queueService->normalizeRouterOsRateInput($item->limit_at, $item->queue_type);
                $targetMaxLimit = $this->queueService->normalizeRouterOsRateInput($item->max_limit, $item->queue_type);

                $isChanged = ($live['priority'] !== $targetPriority)
                    || ($this->queueService->normalizeRateForCompare($live['limit_at'], $item->queue_type)
                        !== $this->queueService->normalizeRateForCompare($targetLimitAt, $item->queue_type))
                    || ($this->queueService->normalizeRateForCompare($live['max_limit'], $item->queue_type)
                        !== $this->queueService->normalizeRateForCompare($targetMaxLimit, $item->queue_type));

                if (!$isChanged) {
                    $unchangedNames[] = $item->queue_name;
                    continue;
                }

                try {
                    if ($item->queue_type === 'tree') {
                        $service->updateQueueTree($live['id'], $targetPriority, $targetLimitAt, $targetMaxLimit);
                    } else {
                        $service->updateSimpleQueue($live['id'], $targetPriority, $targetLimitAt, $targetMaxLimit);
                    }
                    $updatedNames[] = $item->queue_name;
                } catch (\Throwable $e) {
                    $failedItems[] = [
                        'queue_name' => $item->queue_name,
                        'error'      => $e->getMessage(),
                    ];
                }
            }

            $service->disconnect();
        } catch (\Throwable $e) {
            $service->disconnect();
            return response()->json([
                'error'   => 'Gagal menerapkan mode queue ke router MikroTik.',
                'details' => $e->getMessage(),
            ], 503);
        }

        $user = $request->user();
        $userName = $user?->name ?? 'Admin';
        $nowWib = now()->setTimezone('Asia/Jakarta');

        // Mark mode active in DB
        DB::transaction(function () use ($device, $mode, $user) {
            MikrotikQueueMode::where('device_id', $device->id)
                ->where('id', '!=', $mode->id)
                ->update(['is_active' => false]);

            $mode->update([
                'is_active'       => true,
                'last_applied_at' => now(),
                'last_applied_by' => $user?->id,
            ]);
        });

        // Write audit log
        $prevName = $previousMode?->name;
        $logMessage = $prevName && $prevName !== $mode->name
            ? "Mode Queue diganti: '{$prevName}' → '{$mode->name}' oleh {$userName} (" . count($updatedNames) . " queue diperbarui)"
            : "Mode Queue '{$mode->name}' diterapkan oleh {$userName} (" . count($updatedNames) . " queue diperbarui)";

        $applyMeta = [
            'type'          => 'queue_mode_switch',
            'previous_mode' => $prevName,
            'new_mode'      => $mode->name,
            'mode_id'       => $mode->id,
            'updated'       => count($updatedNames),
            'unchanged'     => count($unchangedNames),
            'missing'       => $missingNames,
            'failed'        => $failedItems,
        ];

        DeviceLog::create([
            'device_id'  => $device->id,
            'user_id'    => $user?->id,
            'event_type' => 'config_change',
            'message'    => $logMessage,
            'metadata'   => $applyMeta,
        ]);

        ActivityLog::record(
            user: $user,
            categoryLabel: 'MikroTik Queue',
            action: 'Switch Mode Queue',
            target: "{$device->name} ({$device->ip_address})",
            detail: $logMessage,
            level: !empty($failedItems) ? 'warning' : 'success',
            deviceId: $device->id,
            metadata: $applyMeta,
            category: 'queue',
        );

        // Send concise Telegram notification (WIB) with full actor identity
        $user?->loadMissing('role');
        $actorLabel = $userName
            . ($user?->username ? " (@{$user->username})" : '')
            . ($user?->role?->name ? " · {$user->role->name}" : '');
        $timeStr = $nowWib->format('Y-m-d H:i:s') . ' WIB';
        $modeLine = $prevName && $prevName !== $mode->name
            ? "🔄 *Perubahan Mode:* `{$prevName}` ➔ *{$mode->name}*\n"
            : "🔄 *Mode Aktif:* *{$mode->name}*\n";

        $tgMsg = "🎛 *[QUEUE MODE SWITCH] MIKROTIK* 🎛\n\n"
            . "🖥 *Router:* {$device->name} (`{$device->ip_address}`)\n"
            . $modeLine
            . "👤 *Pelaku:* {$actorLabel}\n\n"
            . "📊 *Ringkasan Penerapan:*\n"
            . "• Diperbarui: *" . count($updatedNames) . "* queue\n"
            . "• Sudah sesuai: *" . count($unchangedNames) . "* queue\n";

        if (!empty($missingNames)) {
            $tgMsg .= "• Tidak ditemukan di router: *" . count($missingNames) . "* queue\n";
        }
        if (!empty($failedItems)) {
            $tgMsg .= "• ⚠️ Gagal diubah: *" . count($failedItems) . "* queue\n";
        }

        $tgMsg .= "\n⏰ *Waktu:* {$timeStr}";
        $this->queueService->sendTelegramMessage($tgMsg);

        $mode->load(['appliedBy:id,name']);
        $mode->loadCount('items');

        return response()->json([
            'message' => "Mode '{$mode->name}' berhasil diterapkan ke {$device->name}.",
            'mode'    => $mode,
            'result'  => [
                'updated_count'   => count($updatedNames),
                'unchanged_count' => count($unchangedNames),
                'missing_count'   => count($missingNames),
                'failed_count'    => count($failedItems),
                'updated'         => $updatedNames,
                'missing'         => $missingNames,
                'failed'          => $failedItems,
                'applied_at'      => $nowWib->toIso8601String(),
            ],
        ]);
    }

    /**
     * POST /api/devices/{device}/queues/update
     * Directly edit a single Queue Tree or Simple Queue entry on the MikroTik router.
     */
    public function updateSingleQueue(Request $request, Device $device): JsonResponse
    {
        $guard = $this->validateMikrotikDevice($device);
        if ($guard instanceof JsonResponse) {
            return $guard;
        }
        $creds = $guard;

        $validated = $request->validate([
            'queue_type' => ['required', Rule::in(['tree', 'simple'])],
            'queue_name' => ['required', 'string', 'max:150'],
            'priority'   => ['required', 'string', 'max:16'],
            'limit_at'   => ['required', 'string', 'max:50'],
            'max_limit'  => ['required', 'string', 'max:50'],
            'disabled'   => ['nullable', 'boolean'],
        ]);

        $type      = $validated['queue_type'];
        $name      = trim($validated['queue_name']);
        $priority  = $this->queueService->normalizePriorityInput($validated['priority'], $type);
        $limitAt   = $this->queueService->normalizeRouterOsRateInput($validated['limit_at'], $type);
        $maxLimit  = $this->queueService->normalizeRouterOsRateInput($validated['max_limit'], $type);
        $disabled  = array_key_exists('disabled', $validated) && $validated['disabled'] !== null
            ? (bool)$validated['disabled']
            : null;

        $service = new MikrotikService($device->ip_address, $creds['api_port'], 8);

        try {
            $service->connect($creds['api_user'], $creds['api_pass']);
            $liveMap = $this->fetchLiveQueueMap($service);
            $live = $liveMap["{$type}:{$name}"] ?? null;

            if (!$live || empty($live['id'])) {
                $service->disconnect();
                return response()->json([
                    'error' => "Queue '{$name}' tidak ditemukan di router MikroTik.",
                ], 404);
            }

            if ($type === 'tree') {
                $service->updateQueueTree($live['id'], $priority, $limitAt, $maxLimit, $disabled);
            } else {
                $service->updateSimpleQueue($live['id'], $priority, $limitAt, $maxLimit, $disabled);
            }

            $service->disconnect();
        } catch (\Throwable $e) {
            $service->disconnect();
            return response()->json([
                'error'   => "Gagal memperbarui queue '{$name}' di router MikroTik.",
                'details' => $e->getMessage(),
            ], 503);
        }

        $user = $request->user();
        $userName = $user?->name ?? 'Admin';
        $typeLabel = $type === 'tree' ? 'Queue Tree' : 'Simple Queue';
        $stateNote = $disabled === null ? '' : ($disabled ? ' [Disabled]' : ' [Enabled]');

        DeviceLog::create([
            'device_id'  => $device->id,
            'user_id'    => $user?->id,
            'event_type' => 'config_change',
            'message'    => "{$typeLabel} '{$name}' diubah oleh {$userName}: Priority={$priority}, Limit-At={$limitAt}, Max-Limit={$maxLimit}{$stateNote}",
            'metadata'   => [
                'action'     => 'queue_single_edit',
                'type'       => 'queue_single_edit',
                'queue_type' => $type,
                'queue_name' => $name,
                'priority'   => $priority,
                'limit_at'   => $limitAt,
                'max_limit'  => $maxLimit,
                'disabled'   => $disabled,
            ],
        ]);

        AuditNotificationService::notify(
            $user,
            'MikroTik Queue',
            "Edit {$typeLabel}",
            "{$device->name} ({$device->ip_address})",
            "Queue '{$name}': Priority={$priority}, Limit-At={$limitAt}, Max-Limit={$maxLimit}{$stateNote}",
            '🎚️',
            $device->id,
            'info',
            [
                'queue_type' => $type,
                'queue_name' => $name,
                'priority'   => $priority,
                'limit_at'   => $limitAt,
                'max_limit'  => $maxLimit,
                'disabled'   => $disabled,
            ]
        );

        return response()->json([
            'message' => "Queue '{$name}' berhasil diperbarui di router.",
            'queue'   => [
                'queue_type' => $type,
                'queue_name' => $name,
                'priority'   => $priority,
                'limit_at'   => $limitAt,
                'max_limit'  => $maxLimit,
                'disabled'   => $disabled,
            ],
        ]);
    }

    // =========================================================================
    // Helpers
    // =========================================================================

    private function validateMikrotikDevice(Device $device): array|JsonResponse
    {
        if (!$device->is_active) {
            return response()->json(['error' => 'Perangkat sedang non-aktif.'], 400);
        }
        if ($device->vendor !== 'mikrotik') {
            return response()->json(['error' => 'Fitur ini khusus untuk perangkat MikroTik.'], 400);
        }
        $creds = $this->credService->getMikrotikCredentials($device);
        if (!$creds) {
            return response()->json(['error' => 'Kredensial API MikroTik belum dikonfigurasi.'], 422);
        }
        return $creds;
    }

    /**
     * Replace all items on a queue mode with normalized values.
     */
    private function syncModeItems(MikrotikQueueMode $mode, array $items): void
    {
        $mode->items()->delete();

        $now = now();
        $deduped = [];

        foreach ($items as $item) {
            $type = $item['queue_type'];
            $name = trim((string)$item['queue_name']);
            if ($name === '') {
                continue;
            }
            $dedupKey = "{$type}:{$name}";
            $deduped[$dedupKey] = [
                'queue_mode_id'    => $mode->id,
                'queue_type'       => $type,
                'queue_name'       => $name,
                'parent_or_target' => isset($item['parent_or_target']) ? trim((string)$item['parent_or_target']) : null,
                'priority'         => $this->queueService->normalizePriorityInput((string)$item['priority'], $type),
                'limit_at'         => $this->queueService->normalizeRouterOsRateInput((string)$item['limit_at'], $type),
                'max_limit'        => $this->queueService->normalizeRouterOsRateInput((string)$item['max_limit'], $type),
                'created_at'       => $now,
                'updated_at'       => $now,
            ];
        }

        if (!empty($deduped)) {
            MikrotikQueueModeItem::insert(array_values($deduped));
        }
    }

    /**
     * Fetch live Queue Trees and Simple Queues from an open RouterOS session,
     * indexed by "{type}:{name}".
     */
    private function fetchLiveQueueMap(MikrotikService $service): array
    {
        $threshold = $this->queueService->getThreshold();
        $trees  = $this->queueService->parseQueueTrees($service->getQueueTrees(), $threshold);
        $simple = $this->queueService->parseSimpleQueues($service->getSimpleQueues(), $threshold);

        $map = [];
        foreach ($trees as $t) {
            $map['tree:' . $t['name']] = [
                'id'               => $t['id'],
                'name'             => $t['name'],
                'parent_or_target' => $t['parent'] ?? 'global',
                'priority'         => $this->queueService->normalizePriorityInput((string)($t['priority'] ?? '8'), 'tree'),
                'limit_at'         => $t['limit_at_routeros'] ?? '0',
                'max_limit'        => $t['max_limit_routeros'] ?? '0',
            ];
        }

        foreach ($simple as $q) {
            $map['simple:' . $q['name']] = [
                'id'               => $q['id'],
                'name'             => $q['name'],
                'parent_or_target' => $q['target'] ?? '',
                'priority'         => $this->queueService->normalizePriorityInput((string)($q['priority'] ?? '8/8'), 'simple'),
                'limit_at'         => $q['limit_at_routeros'] ?? '0/0',
                'max_limit'        => $q['max_limit_routeros'] ?? '0/0',
            ];
        }

        return $map;
    }
}

