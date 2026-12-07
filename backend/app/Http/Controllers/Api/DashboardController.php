<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Device;
use App\Models\DeviceLog;
use App\Models\MikrotikTrafficLog;
use App\Models\Setting;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class DashboardController extends Controller
{
    /**
     * GET /api/dashboard/summary
     * Returns comprehensive NOC Command Center stats, MikroTik routers/modes,
     * top interfaces, server health, watchlist, alerts, and config activities.
     */
    public function summary(): JsonResponse
    {
        $totalDevices     = Device::count();
        $scannableList    = Device::whereNotNull('ip_address')
            ->where('ip_address', '!=', '')
            ->get(['id', 'status']);
        $scannableDevices = $scannableList->count();
        $upDevices        = Device::up()->count();
        $downDevices      = Device::down()->count();
        $unknownDevices   = Device::where('status', 'unknown')
            ->whereNotNull('ip_address')
            ->where('ip_address', '!=', '')
            ->count();
        $snmpDevices      = Device::snmpEnabled()->count();

        // Hybrid Uptime: exact 24h SLA from status_change transitions + real-time availability
        $uptimeRealtimePct = $scannableDevices > 0
            ? round(($upDevices / $scannableDevices) * 100, 1)
            : 0;
        $uptime24h = $this->calculate24hUptime($scannableList, $uptimeRealtimePct);

        // Last scan time = most recent last_seen_at across all devices
        $lastScanAt = Device::whereNotNull('last_seen_at')->max('last_seen_at');

        // 1. Recent critical alerts (DOWN status changes and Queue overload alerts in last 24h)
        $recentAlerts = DeviceLog::whereIn('event_type', ['status_change', 'error'])
            ->where('created_at', '>=', now()->subDay())
            ->where(function ($q) {
                $q->whereJsonContains('metadata->after', 'down')
                  ->orWhereJsonContains('metadata->type', 'simple_queue')
                  ->orWhereJsonContains('metadata->type', 'queue_tree');
            })
            ->with('device:id,name,ip_address')
            ->latest()
            ->take(8)
            ->get()
            ->map(fn ($log) => [
                'id'             => $log->id,
                'device_id'      => $log->device_id,
                'device_name'    => $log->device?->name ?? 'Unknown Device',
                'ip_address'     => $log->device?->ip_address,
                'message'        => $log->message,
                'is_queue'       => in_array($log->metadata['type'] ?? '', ['simple_queue', 'queue_tree']),
                'time'           => $log->created_at?->diffForHumans(),
                'created_at_wib' => $log->created_at?->copy()->setTimezone('Asia/Jakarta')->format('d M H:i'),
            ]);

        // 2. Recent config change activities (Switch Mode Queue, Single Queue Edit, Port Toggle, Reboot, etc.)
        $recentActivities = DeviceLog::where('event_type', 'config_change')
            ->with(['device:id,name,ip_address', 'user:id,name'])
            ->latest()
            ->take(8)
            ->get()
            ->map(fn ($log) => [
                'id'             => $log->id,
                'device_id'      => $log->device_id,
                'device_name'    => $log->device?->name ?? 'System',
                'ip_address'     => $log->device?->ip_address,
                'user_name'      => $log->user?->name ?? 'System',
                'action'         => $log->metadata['action'] ?? 'config_change',
                'mode_name'      => $log->metadata['mode_name'] ?? null,
                'message'        => $log->message,
                'time'           => $log->created_at?->diffForHumans(),
                'created_at_wib' => $log->created_at?->copy()->setTimezone('Asia/Jakarta')->format('d M H:i'),
            ]);

        // 3. Devices by Type (with UP / DOWN breakdown)
        $devicesByType = Device::with('deviceType')
            ->selectRaw("type, count(*) as count, SUM(CASE WHEN status = 'up' THEN 1 ELSE 0 END) as up_count, SUM(CASE WHEN status = 'down' THEN 1 ELSE 0 END) as down_count")
            ->groupBy('type')
            ->orderByDesc('count')
            ->get()
            ->map(function ($item) {
                return [
                    'type'       => $item->type,
                    'label'      => $item->deviceType?->label ?? ucfirst($item->type ?: 'unknown'),
                    'count'      => (int) $item->count,
                    'up_count'   => (int) $item->up_count,
                    'down_count' => (int) $item->down_count,
                    'icon_svg'   => $item->deviceType?->icon_svg,
                ];
            });

        // 4. Internet / WAN status
        $internet = [
            'status'      => Setting::where('key', 'internet_status')->value('value') ?? 'unknown',
            'latency_ms'  => (float) (Setting::where('key', 'internet_latency')->value('value') ?? 0),
            'packet_loss' => (float) (Setting::where('key', 'internet_packet_loss')->value('value') ?? 0),
            'target'      => Setting::where('key', 'internet_target')->value('value') ?? '8.8.8.8',
            'checked_at'  => Setting::where('key', 'internet_checked_at')->value('value'),
        ];

        // 5. MikroTik Routers & Queue Modes
        $hasQueueModesTable = Schema::hasTable('mikrotik_queue_modes');
        $mikrotikQuery = Device::where('vendor', 'mikrotik')
            ->where('is_active', true)
            ->orderByRaw("CASE WHEN status = 'up' THEN 0 ELSE 1 END")
            ->orderBy('name');

        if ($hasQueueModesTable) {
            $mikrotikQuery->with([
                'queueModes' => fn ($q) => $q->withCount('items')
                    ->with('appliedBy:id,name')
                    ->orderByDesc('is_active')
                    ->orderBy('name'),
            ]);
        }

        $mikrotikDevices = $mikrotikQuery->get();

        $mikrotikRouters = $mikrotikDevices->map(function (Device $device) use ($hasQueueModesTable) {
            $modes = $hasQueueModesTable
                ? $device->queueModes->map(fn ($m) => [
                    'id'                 => $m->id,
                    'name'               => $m->name,
                    'description'        => $m->description,
                    'color'              => $m->color ?? 'zinc',
                    'is_active'          => (bool) $m->is_active,
                    'items_count'        => (int) ($m->items_count ?? 0),
                    'last_applied_at'    => $m->last_applied_at?->copy()->setTimezone('Asia/Jakarta')->format('d M H:i'),
                    'last_applied_human' => $m->last_applied_at?->diffForHumans(),
                    'applied_by'         => $m->appliedBy?->name,
                ])->values()
                : collect();

            $activeMode = $modes->firstWhere('is_active', true);

            return [
                'id'          => $device->id,
                'name'        => $device->name,
                'ip_address'  => $device->ip_address,
                'status'      => $device->status,
                'latency_ms'  => $device->latency_ms,
                'active_mode' => $activeMode,
                'modes'       => $modes,
            ];
        })->values();

        // 6. Top 5 Busy Interfaces per MikroTik router (latest snapshot from mikrotik_traffic_logs)
        $topInterfaces = [];
        if (Schema::hasTable('mikrotik_traffic_logs') && $mikrotikDevices->isNotEmpty()) {
            foreach ($mikrotikDevices as $router) {
                $latestRecordedAt = MikrotikTrafficLog::where('device_id', $router->id)
                    ->max('recorded_at');

                if (!$latestRecordedAt) {
                    $topInterfaces[(string) $router->id] = [];
                    continue;
                }

                // Take rows from the latest snapshot batch (within 10s of max recorded_at)
                $batchStart = Carbon::parse($latestRecordedAt)->subSeconds(10);
                $rows = MikrotikTrafficLog::where('device_id', $router->id)
                    ->where('recorded_at', '>=', $batchStart)
                    ->orderByDesc('recorded_at')
                    ->get();

                $byInterface = [];
                foreach ($rows as $row) {
                    if (!isset($byInterface[$row->interface_name])) {
                        $rx = (int) $row->rx_bps;
                        $tx = (int) $row->tx_bps;
                        $byInterface[$row->interface_name] = [
                            'name'        => $row->interface_name,
                            'rx_bps'      => $rx,
                            'tx_bps'      => $tx,
                            'total_bps'   => $rx + $tx,
                            'recorded_at' => $row->recorded_at?->copy()->setTimezone('Asia/Jakarta')->format('H:i:s'),
                        ];
                    }
                }

                usort($byInterface, fn ($a, $b) => $b['total_bps'] <=> $a['total_bps']);
                $topInterfaces[(string) $router->id] = array_slice($byInterface, 0, 5);
            }
        }

        // 7. Server / VPS Health (latest row from vps_metrics per active server device)
        $serverHealth = [];
        $serverDevices = Device::where('vendor', 'server')
            ->where('is_active', true)
            ->orderByRaw("CASE WHEN status = 'down' THEN 0 ELSE 1 END")
            ->orderBy('name')
            ->get();

        $hasVpsTable = Schema::hasTable('vps_metrics');
        foreach ($serverDevices as $srv) {
            $row = $hasVpsTable
                ? DB::table('vps_metrics')
                    ->where('device_id', $srv->id)
                    ->orderByDesc('polled_at')
                    ->first()
                : null;

            if (!$row) {
                $serverHealth[] = [
                    'device_id'    => $srv->id,
                    'name'         => $srv->name,
                    'ip_address'   => $srv->ip_address,
                    'status'       => $srv->status,
                    'latency_ms'   => $srv->latency_ms,
                    'has_metrics'  => false,
                    'cpu_used_pct' => null,
                    'cpu_cores'    => null,
                    'mem_used_pct' => null,
                    'mem_used_mb'  => null,
                    'mem_total_mb' => null,
                    'disk_used_pct'=> null,
                    'disk_used_gb' => null,
                    'disk_total_gb'=> null,
                    'uptime_human' => null,
                    'polled_at'    => null,
                ];
                continue;
            }

            $diskPartitions = json_decode($row->disk_partitions, true) ?? [];
            $diskTotalKb    = array_sum(array_column($diskPartitions, 'total_kb'));
            $diskUsedKb     = array_sum(array_column($diskPartitions, 'used_kb'));
            $diskUsedPct    = $diskTotalKb > 0 ? round(($diskUsedKb / $diskTotalKb) * 100, 1) : 0;

            $memUsedKb   = max(0, ($row->mem_total_kb ?? 0) - ($row->mem_free_kb ?? 0) - ($row->mem_cached_kb ?? 0));
            $memUsedPct  = ($row->mem_total_kb ?? 0) > 0
                ? round(($memUsedKb / $row->mem_total_kb) * 100, 1)
                : 0;
            $cpuUsedPct  = round(max(0, min(100, 100 - ($row->cpu_idle ?? 0))), 1);

            $uptimeSec   = (int) ($row->uptime_sec ?? 0);
            $uptimeDays  = intdiv($uptimeSec, 86400);
            $uptimeHours = intdiv($uptimeSec % 86400, 3600);
            $uptimeMins  = intdiv($uptimeSec % 3600, 60);

            $serverHealth[] = [
                'device_id'     => $srv->id,
                'name'          => $srv->name,
                'ip_address'    => $srv->ip_address,
                'status'        => $srv->status,
                'latency_ms'    => $srv->latency_ms,
                'has_metrics'   => true,
                'cpu_used_pct'  => $cpuUsedPct,
                'cpu_cores'     => property_exists($row, 'cpu_cores') && $row->cpu_cores ? (int) $row->cpu_cores : null,
                'mem_used_pct'  => $memUsedPct,
                'mem_used_mb'   => round($memUsedKb / 1024, 0),
                'mem_total_mb'  => round(($row->mem_total_kb ?? 0) / 1024, 0),
                'disk_used_pct' => $diskUsedPct,
                'disk_used_gb'  => round($diskUsedKb / 1024 / 1024, 1),
                'disk_total_gb' => round($diskTotalKb / 1024 / 1024, 1),
                'uptime_human'  => "{$uptimeDays}d {$uptimeHours}h {$uptimeMins}m",
                'polled_at'     => Carbon::parse($row->polled_at, 'UTC')->setTimezone('Asia/Jakarta')->format('H:i'),
                'polled_human'  => Carbon::parse($row->polled_at, 'UTC')->diffForHumans(),
            ];
        }

        // 8. Watchlist: DOWN devices first, followed by highest latency UP devices (top 6)
        $downList = Device::where('is_active', true)
            ->where('status', 'down')
            ->whereNotNull('ip_address')
            ->where('ip_address', '!=', '')
            ->orderByDesc('last_seen_at')
            ->take(6)
            ->get();

        $remainingSlots = max(0, 6 - $downList->count());
        $highLatencyList = $remainingSlots > 0
            ? Device::where('is_active', true)
                ->where('status', 'up')
                ->whereNotNull('latency_ms')
                ->where('latency_ms', '>', 0)
                ->orderByDesc('latency_ms')
                ->take($remainingSlots)
                ->get()
            : collect();

        $watchlist = $downList->concat($highLatencyList)->map(fn (Device $d) => [
            'id'              => $d->id,
            'name'            => $d->name,
            'ip_address'      => $d->ip_address,
            'type'            => $d->type,
            'vendor'          => $d->vendor,
            'status'          => $d->status,
            'latency_ms'      => $d->latency_ms !== null ? round((float) $d->latency_ms, 1) : null,
            'last_seen_at'    => $d->last_seen_at?->toIso8601String(),
            'last_seen_human' => $d->last_seen_at?->diffForHumans(),
        ])->values();

        return response()->json([
            'summary' => [
                'total_devices'           => $totalDevices,
                'scannable_devices'       => $scannableDevices,
                'up_devices'              => $upDevices,
                'down_devices'            => $downDevices,
                'unknown_devices'         => $unknownDevices,
                'snmp_devices'            => $snmpDevices,
                'mikrotik_count'          => $mikrotikDevices->count(),
                'server_count'            => $serverDevices->count(),
                'uptime_percent'          => $uptime24h['percent'],
                'uptime_24h_percent'      => $uptime24h['percent'],
                'uptime_realtime_percent' => $uptimeRealtimePct,
                'uptime_source'           => $uptime24h['source'],
                'last_scan_at'            => $lastScanAt,
                'internet'                => $internet,
            ],
            'internet'          => $internet,
            'mikrotik_routers'  => $mikrotikRouters,
            'top_interfaces'    => $topInterfaces,
            'server_health'     => $serverHealth,
            'watchlist'         => $watchlist,
            'recent_alerts'     => $recentAlerts,
            'recent_activities' => $recentActivities,
            'devices_by_type'   => $devicesByType,
        ]);
    }

    /**
     * Calculate exact 24-hour SLA uptime percentage across scannable devices
     * by walking `status_change` transition logs in [now - 24h, now].
     * Automatically falls back to real-time availability if no known devices exist.
     */
    private function calculate24hUptime($scannableList, float $fallbackPct): array
    {
        $monitored = $scannableList->filter(fn ($d) => in_array($d->status, ['up', 'down'], true));
        if ($monitored->isEmpty()) {
            return ['percent' => $fallbackPct, 'source' => 'realtime'];
        }

        $windowSeconds = 86400; // 24 hours
        $now           = now();
        $windowStart   = $now->copy()->subSeconds($windowSeconds);
        $windowStartTs = $windowStart->getTimestamp();
        $nowTs         = $now->getTimestamp();

        $deviceIds = $monitored->pluck('id')->all();
        $logsByDevice = DeviceLog::whereIn('device_id', $deviceIds)
            ->where('event_type', 'status_change')
            ->where('created_at', '>=', $windowStart)
            ->orderBy('created_at', 'asc')
            ->get(['device_id', 'metadata', 'created_at'])
            ->groupBy('device_id');

        $totalDowntimeSec = 0;

        foreach ($monitored as $device) {
            $logs = $logsByDevice->get($device->id);

            if (!$logs || $logs->isEmpty()) {
                // No status transitions in the last 24h -> device stayed in its current status all 24h
                if ($device->status === 'down') {
                    $totalDowntimeSec += $windowSeconds;
                }
                continue;
            }

            $firstBefore = $logs->first()->metadata['before'] ?? null;
            $state = in_array($firstBefore, ['up', 'down'], true) ? $firstBefore : $device->status;
            $cursor = $windowStartTs;
            $deviceDown = 0;

            foreach ($logs as $log) {
                $t = $log->created_at ? $log->created_at->getTimestamp() : $cursor;
                $t = max($cursor, min($nowTs, $t));

                if ($state === 'down') {
                    $deviceDown += ($t - $cursor);
                }

                $after = $log->metadata['after'] ?? null;
                if (in_array($after, ['up', 'down'], true)) {
                    $state = $after;
                }
                $cursor = $t;
            }

            if ($state === 'down' && $nowTs > $cursor) {
                $deviceDown += ($nowTs - $cursor);
            }

            $totalDowntimeSec += min($windowSeconds, max(0, $deviceDown));
        }

        $totalCapacitySec = $monitored->count() * $windowSeconds;
        $pct = $totalCapacitySec > 0
            ? round((($totalCapacitySec - $totalDowntimeSec) / $totalCapacitySec) * 100, 1)
            : $fallbackPct;

        return [
            'percent' => max(0.0, min(100.0, $pct)),
            'source'  => '24h',
        ];
    }
}
