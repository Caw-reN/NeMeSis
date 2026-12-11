<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Device;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\StreamedResponse;

class LogController extends Controller
{
    public const CATEGORIES = [
        ['key' => 'auth',         'label' => 'Autentikasi'],
        ['key' => 'device',       'label' => 'Perangkat'],
        ['key' => 'config',       'label' => 'Konfigurasi'],
        ['key' => 'queue',        'label' => 'Queue & Mode'],
        ['key' => 'topology',     'label' => 'Topologi'],
        ['key' => 'user',         'label' => 'Manajemen User'],
        ['key' => 'role',         'label' => 'Manajemen Role'],
        ['key' => 'setting',      'label' => 'Pengaturan'],
        ['key' => 'device_alert', 'label' => 'Status & Alert'],
        ['key' => 'device_scan',  'label' => 'Scan Perangkat'],
        ['key' => 'system',       'label' => 'Sistem'],
    ];

    /**
     * GET /api/logs
     * Unified paginated timeline merging activity_logs (all user/auth/config/CRUD/system events)
     * and device_logs (automated UP/DOWN status changes, VPS/Queue alerts, discovery, scans).
     */
    public function index(Request $request): JsonResponse
    {
        $perPage = min(max((int) $request->integer('per_page', 30), 10), 100);
        $page    = max((int) $request->integer('page', 1), 1);

        $baseQuery = $this->buildFilteredQuery($request);

        $total = (clone $baseQuery)->count();
        $rows  = (clone $baseQuery)
            ->orderByDesc('created_at')
            ->orderByDesc('raw_id')
            ->forPage($page, $perPage)
            ->get();

        $items = $rows->map(fn ($row) => $this->transformRow($row))->values();

        // Global summary counts for KPI cards
        $summary = $this->buildSummaryCounts();

        $payload = [
            'data'    => $items,
            'meta'    => [
                'current_page' => $page,
                'last_page'    => max((int) ceil($total / $perPage), 1),
                'per_page'     => $perPage,
                'total'        => $total,
                'from'         => $total > 0 ? (($page - 1) * $perPage) + 1 : 0,
                'to'           => $total > 0 ? min($page * $perPage, $total) : 0,
            ],
            'summary' => $summary,
        ];

        // Include filter dropdown options on initial load or when requested
        if ($request->boolean('include_filters', true)) {
            $payload['filters'] = [
                'categories' => self::CATEGORIES,
                'users'      => User::orderBy('name')->get(['id', 'name', 'username']),
                'devices'    => Device::orderBy('name')->get(['id', 'name', 'ip_address']),
            ];
        }

        return response()->json($payload);
    }

    /**
     * GET /api/logs/export
     * Download filtered unified logs as UTF-8 CSV (Excel-friendly with BOM).
     */
    public function export(Request $request): StreamedResponse
    {
        $rows = $this->buildFilteredQuery($request)
            ->orderByDesc('created_at')
            ->orderByDesc('raw_id')
            ->limit(5000)
            ->get();

        ActivityLog::record(
            user: $request->user(),
            categoryLabel: 'Sistem',
            action: 'Export Log Aktivitas (CSV)',
            target: 'Logs Center',
            detail: 'Mengekspor ' . $rows->count() . ' baris log ke file CSV.',
            level: 'info',
            category: 'system',
        );

        $filename = 'nemesis-logs-' . now()->setTimezone('Asia/Jakarta')->format('Ymd-His') . '.csv';

        return response()->streamDownload(function () use ($rows) {
            $out = fopen('php://output', 'w');
            // UTF-8 BOM for Microsoft Excel
            fwrite($out, "\xEF\xBB\xBF");

            fputcsv($out, [
                'Waktu (WIB)',
                'Sumber',
                'Kategori',
                'Level',
                'Pelaku',
                'Username',
                'Role',
                'Aksi',
                'Target',
                'Detail',
                'Perangkat',
                'IP Client',
                'Perangkat/Browser',
                'Endpoint',
            ]);

            foreach ($rows as $row) {
                $timeWib = $row->created_at
                    ? Carbon::parse($row->created_at)->setTimezone('Asia/Jakarta')->format('Y-m-d H:i:s')
                    : '';

                $deviceLabel = $row->device_name
                    ? ($row->device_ip ? "{$row->device_name} ({$row->device_ip})" : $row->device_name)
                    : '';

                fputcsv($out, [
                    $timeWib,
                    $row->source === 'activity' ? 'Aktivitas User' : 'Event Perangkat',
                    $row->category_label,
                    strtoupper((string) $row->level),
                    $row->actor_name,
                    $row->actor_username ? "@{$row->actor_username}" : '',
                    $row->actor_role ?? '',
                    $row->action,
                    $row->target ?? '',
                    $row->detail ?? '',
                    $deviceLabel,
                    $row->ip_address ?? '',
                    $row->user_agent ?? '',
                    trim(($row->http_method ? $row->http_method . ' ' : '') . ($row->endpoint ?? '')),
                ]);
            }

            fclose($out);
        }, $filename, [
            'Content-Type' => 'text/csv; charset=UTF-8',
        ]);
    }

    /**
     * Build the unified UNION ALL query and apply request filters safely.
     */
    private function buildFilteredQuery(Request $request): Builder
    {
        $activityQuery = DB::table('activity_logs as al')
            ->leftJoin('devices as d', 'd.id', '=', 'al.device_id')
            ->selectRaw("
                CONCAT('act_', al.id) AS uid,
                'activity' AS source,
                al.id AS raw_id,
                al.user_id AS user_id,
                al.actor_name AS actor_name,
                al.actor_username AS actor_username,
                al.actor_role AS actor_role,
                al.device_id AS device_id,
                d.name AS device_name,
                d.ip_address AS device_ip,
                al.category AS category,
                al.category_label AS category_label,
                al.action AS action,
                al.level AS level,
                al.target AS target,
                al.detail AS detail,
                al.ip_address AS ip_address,
                al.user_agent AS user_agent,
                al.http_method AS http_method,
                al.endpoint AS endpoint,
                CAST(al.metadata AS CHAR) AS metadata,
                al.created_at AS created_at
            ");

        $deviceEventQuery = DB::table('device_logs as dl')
            ->leftJoin('devices as d', 'd.id', '=', 'dl.device_id')
            ->leftJoin('users as u', 'u.id', '=', 'dl.user_id')
            ->leftJoin('roles as r', 'r.id', '=', 'u.role_id')
            ->where('dl.event_type', '!=', 'config_change')
            ->selectRaw("
                CONCAT('dev_', dl.id) AS uid,
                'device_event' AS source,
                dl.id AS raw_id,
                dl.user_id AS user_id,
                COALESCE(u.name, 'System / Worker') AS actor_name,
                u.username AS actor_username,
                COALESCE(r.name, 'NMS Worker') AS actor_role,
                dl.device_id AS device_id,
                d.name AS device_name,
                d.ip_address AS device_ip,
                CASE
                    WHEN dl.event_type IN ('status_change', 'error', 'alert') THEN 'device_alert'
                    WHEN dl.event_type = 'discovery' THEN 'topology'
                    ELSE 'device_scan'
                END AS category,
                CASE
                    WHEN dl.event_type = 'status_change' THEN 'Status Perangkat'
                    WHEN dl.event_type = 'error' THEN 'Error & Overload'
                    WHEN dl.event_type = 'alert' THEN 'Alert Perangkat'
                    WHEN dl.event_type = 'discovery' THEN 'Discovery'
                    ELSE 'Scan Perangkat'
                END AS category_label,
                CASE
                    WHEN dl.event_type = 'status_change' AND LOWER(dl.message) LIKE '%recovered%' THEN 'Queue Kembali Normal'
                    WHEN dl.event_type = 'status_change' AND (LOWER(dl.message) LIKE '%→ down%' OR LOWER(dl.message) LIKE '%-> down%') THEN 'Perangkat DOWN'
                    WHEN dl.event_type = 'status_change' AND (LOWER(dl.message) LIKE '%→ up%' OR LOWER(dl.message) LIKE '%-> up%') THEN 'Perangkat UP'
                    WHEN dl.event_type = 'status_change' THEN 'Perubahan Status Perangkat'
                    WHEN dl.event_type = 'error' THEN 'Error / Overload Terdeteksi'
                    WHEN dl.event_type = 'alert' THEN 'Peringatan Resource Perangkat'
                    WHEN dl.event_type = 'discovery' THEN 'Auto-Discovery Perangkat'
                    ELSE 'SNMP / Port Scan'
                END AS action,
                CASE
                    WHEN dl.event_type = 'error' THEN 'error'
                    WHEN dl.event_type = 'alert' THEN 'warning'
                    WHEN dl.event_type = 'status_change' AND (LOWER(dl.message) LIKE '%recovered%' OR LOWER(dl.message) LIKE '%→ up%' OR LOWER(dl.message) LIKE '%-> up%' OR LOWER(dl.message) LIKE '%to up%') THEN 'success'
                    WHEN dl.event_type = 'status_change' AND (LOWER(dl.message) LIKE '%→ down%' OR LOWER(dl.message) LIKE '%-> down%' OR LOWER(dl.message) LIKE '%to down%' OR LOWER(dl.message) LIKE '%offline%') THEN 'error'
                    ELSE 'info'
                END AS level,
                CASE
                    WHEN d.name IS NOT NULL AND d.ip_address IS NOT NULL THEN CONCAT(d.name, ' (', d.ip_address, ')')
                    ELSE COALESCE(d.name, CONCAT('Device #', dl.device_id))
                END AS target,
                dl.message AS detail,
                NULL AS ip_address,
                NULL AS user_agent,
                NULL AS http_method,
                NULL AS endpoint,
                CAST(dl.metadata AS CHAR) AS metadata,
                dl.created_at AS created_at
            ");

        $source = $request->query('source');
        if ($source === 'activity') {
            $query = DB::query()->fromSub($activityQuery, 'logs');
        } elseif ($source === 'device_event') {
            $query = DB::query()->fromSub($deviceEventQuery, 'logs');
        } else {
            $union = $activityQuery->unionAll($deviceEventQuery);
            $query = DB::query()->fromSub($union, 'logs');
        }

        if ($category = trim((string) $request->query('category', ''))) {
            if ($category !== 'all') {
                if ($category === 'user_role') {
                    $query->whereIn('category', ['user', 'role']);
                } else {
                    $query->where('category', $category);
                }
            }
        }

        if ($level = trim((string) $request->query('level', ''))) {
            if ($level !== 'all') {
                if ($level === 'issues') {
                    $query->whereIn('level', ['warning', 'error', 'critical']);
                } else {
                    $query->where('level', $level);
                }
            }
        }

        if ($request->filled('user_id')) {
            $userFilter = (string) $request->query('user_id');
            if ($userFilter === 'system') {
                $query->whereNull('user_id');
            } elseif (is_numeric($userFilter)) {
                $query->where('user_id', (int) $userFilter);
            }
        }

        if ($request->filled('device_id') && is_numeric($request->query('device_id'))) {
            $query->where('device_id', (int) $request->query('device_id'));
        }

        if ($dateFrom = trim((string) $request->query('date_from', ''))) {
            try {
                $fromUtc = Carbon::parse($dateFrom, 'Asia/Jakarta')->startOfDay()->setTimezone(config('app.timezone', 'UTC'));
                $query->where('created_at', '>=', $fromUtc);
            } catch (\Throwable) {
                // ignore invalid date
            }
        }

        if ($dateTo = trim((string) $request->query('date_to', ''))) {
            try {
                $toUtc = Carbon::parse($dateTo, 'Asia/Jakarta')->endOfDay()->setTimezone(config('app.timezone', 'UTC'));
                $query->where('created_at', '<=', $toUtc);
            } catch (\Throwable) {
                // ignore invalid date
            }
        }

        if ($search = trim((string) $request->query('search', ''))) {
            $like = '%' . $search . '%';
            $query->where(function (Builder $q) use ($like) {
                $q->where('action', 'like', $like)
                    ->orWhere('detail', 'like', $like)
                    ->orWhere('target', 'like', $like)
                    ->orWhere('actor_name', 'like', $like)
                    ->orWhere('actor_username', 'like', $like)
                    ->orWhere('device_name', 'like', $like)
                    ->orWhere('device_ip', 'like', $like)
                    ->orWhere('ip_address', 'like', $like)
                    ->orWhere('category_label', 'like', $like);
            });
        }

        return $query;
    }

    /**
     * Fast summary KPIs across both activity_logs and automated device_logs.
     */
    private function buildSummaryCounts(): array
    {
        $todayStart = now('Asia/Jakarta')->startOfDay()->setTimezone(config('app.timezone', 'UTC'));

        $activityTotal = DB::table('activity_logs')->count();
        $activityToday = DB::table('activity_logs')->where('created_at', '>=', $todayStart)->count();
        $activityIssues = DB::table('activity_logs')->whereIn('level', ['warning', 'error', 'critical'])->count();
        $authTotal = DB::table('activity_logs')->where('category', 'auth')->count();

        $deviceTotal = DB::table('device_logs')->where('event_type', '!=', 'config_change')->count();
        $deviceToday = DB::table('device_logs')->where('event_type', '!=', 'config_change')->where('created_at', '>=', $todayStart)->count();
        $deviceIssues = DB::table('device_logs')
            ->where(function ($q) {
                $q->whereIn('event_type', ['error', 'alert'])
                    ->orWhere(function ($q2) {
                        $q2->where('event_type', 'status_change')
                            ->where(function ($q3) {
                                $q3->whereRaw('LOWER(message) LIKE ?', ['%→ down%'])
                                    ->orWhereRaw('LOWER(message) LIKE ?', ['%-> down%'])
                                    ->orWhereRaw('LOWER(message) LIKE ?', ['%to down%'])
                                    ->orWhereRaw('LOWER(message) LIKE ?', ['%offline%']);
                            });
                    });
            })
            ->count();

        return [
            'total'           => $activityTotal + $deviceTotal,
            'user_activities' => $activityTotal,
            'device_events'   => $deviceTotal,
            'warnings_errors' => $activityIssues + $deviceIssues,
            'auth_events'     => $authTotal,
            'today_count'     => $activityToday + $deviceToday,
        ];
    }

    private function transformRow(object $row): array
    {
        $meta = null;
        if (!empty($row->metadata)) {
            $decoded = json_decode((string) $row->metadata, true);
            $meta = is_array($decoded) ? $decoded : null;
        }

        return [
            'uid'            => $row->uid,
            'source'         => $row->source,
            'user_id'        => $row->user_id ? (int) $row->user_id : null,
            'actor_name'     => $row->actor_name,
            'actor_username' => $row->actor_username,
            'actor_role'     => $row->actor_role,
            'device_id'      => $row->device_id ? (int) $row->device_id : null,
            'device_name'    => $row->device_name,
            'device_ip'      => $row->device_ip,
            'category'       => $row->category,
            'category_label' => $row->category_label,
            'action'         => $row->action,
            'level'          => $row->level,
            'target'         => $row->target,
            'detail'         => $row->detail,
            'ip_address'     => $row->ip_address,
            'user_agent'     => $row->user_agent,
            'http_method'    => $row->http_method,
            'endpoint'       => $row->endpoint,
            'metadata'       => $meta,
            'created_at'     => $row->created_at ? Carbon::parse($row->created_at)->toIso8601String() : null,
        ];
    }
}
