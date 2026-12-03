<?php

namespace App\Services;

use App\Models\Device;
use App\Models\MikrotikTrafficLog;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class MikrotikTrafficService
{
    public const RETENTION_DAYS = 7;

    /**
     * Collect live Rx/Tx bps & pps for active/requested interfaces on a MikroTik device.
     *
     * Uses RouterOS `/interface/monitor-traffic =once=` as primary source, with automatic
     * byte-counter delta fallback if monitor-traffic returns empty for an interface.
     *
     * @param  MikrotikService $service             Connected RouterOS API instance
     * @param  Device          $device              Target MikroTik device
     * @param  string[]|null   $requestedInterfaces Optional list of interface names; null = all running
     * @param  array|null      $rawInterfaces       Optional pre-fetched `/interface/print =stats=` result
     * @return array<string, array<string, mixed>>  Keyed by interface name
     */
    public function collectLiveTraffic(
        MikrotikService $service,
        Device $device,
        ?array $requestedInterfaces = null,
        ?array $rawInterfaces = null
    ): array {
        $interfaces = $rawInterfaces ?? $service->getInterfaces();

        $ifaceMeta = [];
        $runningNames = [];

        foreach ($interfaces as $iface) {
            $name = $iface['name'] ?? '';
            if ($name === '') {
                continue;
            }
            $running  = ($iface['running'] ?? 'false') === 'true';
            $disabled = ($iface['disabled'] ?? 'false') === 'true';

            $ifaceMeta[$name] = [
                'name'      => $name,
                'type'      => $iface['type'] ?? 'ether',
                'running'   => $running && !$disabled,
                'disabled'  => $disabled,
                'rx_byte'   => (float)($iface['rx-byte'] ?? 0),
                'tx_byte'   => (float)($iface['tx-byte'] ?? 0),
                'rx_packet' => (float)($iface['rx-packet'] ?? 0),
                'tx_packet' => (float)($iface['tx-packet'] ?? 0),
            ];

            if ($running && !$disabled) {
                $runningNames[] = $name;
            }
        }

        if ($requestedInterfaces !== null && !empty($requestedInterfaces)) {
            $targetNames = array_values(array_intersect($requestedInterfaces, array_keys($ifaceMeta)));
        } else {
            $targetNames = $runningNames;
        }

        $trafficByName = [];

        // Primary: RouterOS /interface/monitor-traffic =once=
        if (!empty($targetNames)) {
            $monitored = $service->monitorTraffic($targetNames);
            foreach ($monitored as $row) {
                $name = $row['name'] ?? '';
                if ($name === '') {
                    continue;
                }
                $meta = $ifaceMeta[$name] ?? null;
                $trafficByName[$name] = [
                    'name'     => $name,
                    'type'     => $meta['type'] ?? 'ether',
                    'running'  => $meta['running'] ?? true,
                    'rx_bps'   => (int)($row['rx-bits-per-second'] ?? 0),
                    'tx_bps'   => (int)($row['tx-bits-per-second'] ?? 0),
                    'rx_pps'   => (int)($row['rx-packets-per-second'] ?? 0),
                    'tx_pps'   => (int)($row['tx-packets-per-second'] ?? 0),
                ];
            }
        }

        // Fallback: byte/packet counter delta via Cache for any target missing from monitor-traffic
        $nowMicro = microtime(true);
        foreach ($targetNames as $name) {
            if (isset($trafficByName[$name])) {
                continue;
            }
            $meta = $ifaceMeta[$name] ?? null;
            if (!$meta) {
                continue;
            }

            $cacheKey = "mk_traffic_delta_{$device->id}_" . md5($name);
            $prev = Cache::get($cacheKey);
            Cache::put($cacheKey, [
                'ts'        => $nowMicro,
                'rx_byte'   => $meta['rx_byte'],
                'tx_byte'   => $meta['tx_byte'],
                'rx_packet' => $meta['rx_packet'],
                'tx_packet' => $meta['tx_packet'],
            ], now()->addMinutes(10));

            $rxBps = 0;
            $txBps = 0;
            $rxPps = 0;
            $txPps = 0;

            if ($prev && ($nowMicro - $prev['ts']) > 0.2) {
                $dt = $nowMicro - $prev['ts'];
                $dRxBytes = max(0, $meta['rx_byte'] - $prev['rx_byte']);
                $dTxBytes = max(0, $meta['tx_byte'] - $prev['tx_byte']);
                $dRxPkts  = max(0, $meta['rx_packet'] - $prev['rx_packet']);
                $dTxPkts  = max(0, $meta['tx_packet'] - $prev['tx_packet']);

                $rxBps = (int)round(($dRxBytes * 8) / $dt);
                $txBps = (int)round(($dTxBytes * 8) / $dt);
                $rxPps = (int)round($dRxPkts / $dt);
                $txPps = (int)round($dTxPkts / $dt);
            }

            $trafficByName[$name] = [
                'name'    => $name,
                'type'    => $meta['type'],
                'running' => $meta['running'],
                'rx_bps'  => $rxBps,
                'tx_bps'  => $txBps,
                'rx_pps'  => $rxPps,
                'tx_pps'  => $txPps,
            ];
        }

        return $trafficByName;
    }

    /**
     * Merge live bps/pps values back into raw `/interface/print =stats=` items
     * so InterfaceTable displays accurate live Rx/Tx rates.
     */
    public function mergeTrafficIntoInterfaces(array $rawInterfaces, array $liveTraffic): array
    {
        return array_map(function (array $iface) use ($liveTraffic) {
            $name = $iface['name'] ?? '';
            if ($name !== '' && isset($liveTraffic[$name])) {
                $iface['rx-bits-per-second']    = (string)$liveTraffic[$name]['rx_bps'];
                $iface['tx-bits-per-second']    = (string)$liveTraffic[$name]['tx_bps'];
                $iface['rx-packets-per-second'] = (string)$liveTraffic[$name]['rx_pps'];
                $iface['tx-packets-per-second'] = (string)$liveTraffic[$name]['tx_pps'];
            } else {
                $iface['rx-bits-per-second']    = $iface['rx-bits-per-second'] ?? '0';
                $iface['tx-bits-per-second']    = $iface['tx-bits-per-second'] ?? '0';
                $iface['rx-packets-per-second'] = $iface['rx-packets-per-second'] ?? '0';
                $iface['tx-packets-per-second'] = $iface['tx-packets-per-second'] ?? '0';
            }
            return $iface;
        }, $rawInterfaces);
    }

    /**
     * Record a snapshot only if at least `$minIntervalSeconds` have elapsed since the last
     * recorded snapshot for this device. Safe to call from high-frequency endpoints (e.g. 3s live poll).
     */
    public function recordSnapshotThrottled(Device $device, array $liveTraffic, int $minIntervalSeconds = 55): int
    {
        $lockKey = "mk_traffic_snap_lock_{$device->id}";
        if (Cache::has($lockKey)) {
            return 0;
        }

        $count = $this->recordSnapshot($device, $liveTraffic);
        if ($count > 0) {
            Cache::put($lockKey, true, now()->addSeconds($minIntervalSeconds));
        }
        return $count;
    }

    /**
     * Persist a traffic snapshot for all running interfaces into `mikrotik_traffic_logs`
     * and periodically prune records older than 7 days.
     */
    public function recordSnapshot(Device $device, array $liveTraffic): int
    {
        if (empty($liveTraffic)) {
            return 0;
        }

        $now = now();
        $rows = [];

        foreach ($liveTraffic as $item) {
            if (empty($item['running'])) {
                continue;
            }
            $rows[] = [
                'device_id'      => $device->id,
                'interface_name' => substr((string)$item['name'], 0, 100),
                'rx_bps'         => max(0, (int)($item['rx_bps'] ?? 0)),
                'tx_bps'         => max(0, (int)($item['tx_bps'] ?? 0)),
                'rx_pps'         => max(0, (int)($item['rx_pps'] ?? 0)),
                'tx_pps'         => max(0, (int)($item['tx_pps'] ?? 0)),
                'recorded_at'    => $now,
            ];
        }

        if (empty($rows)) {
            return 0;
        }

        try {
            MikrotikTrafficLog::insert($rows);
            $this->pruneOldLogsIfDue();
            return count($rows);
        } catch (\Throwable $e) {
            Log::error("Failed to record MikroTik traffic snapshot for device {$device->id}: " . $e->getMessage());
            return 0;
        }
    }

    /**
     * Delete traffic logs older than RETENTION_DAYS (throttled to run at most once every 15 minutes).
     */
    public function pruneOldLogsIfDue(): int
    {
        $lockKey = 'mk_traffic_last_prune';
        if (Cache::has($lockKey)) {
            return 0;
        }

        Cache::put($lockKey, true, now()->addMinutes(15));

        try {
            return MikrotikTrafficLog::where('recorded_at', '<', now()->subDays(self::RETENTION_DAYS))->delete();
        } catch (\Throwable $e) {
            Log::error("Failed to prune old MikroTik traffic logs: " . $e->getMessage());
            return 0;
        }
    }

    /**
     * Query historical traffic time-series for a device with automatic bucket downsampling.
     *
     * Supported ranges: 1h, 6h, 24h, 7d.
     */
    public function getHistory(Device $device, string $range = '1h', ?array $interfaces = null): array
    {
        $config = match ($range) {
            '6h'  => ['minutes' => 360,   'bucket_sec' => 180,  'format' => 'H:i'],
            '24h' => ['minutes' => 1440,  'bucket_sec' => 600,  'format' => 'H:i'],
            '7d'  => ['minutes' => 10080, 'bucket_sec' => 3600, 'format' => 'd/m H:i'],
            default => ['minutes' => 60,  'bucket_sec' => 60,   'format' => 'H:i'],
        };

        $since = now()->subMinutes($config['minutes']);
        $bucketSec = $config['bucket_sec'];

        // Discover all interfaces that have data in this timeframe
        $availableInterfaces = MikrotikTrafficLog::where('device_id', $device->id)
            ->where('recorded_at', '>=', $since)
            ->distinct()
            ->orderBy('interface_name')
            ->pluck('interface_name')
            ->values()
            ->all();

        $query = DB::table('mikrotik_traffic_logs')
            ->selectRaw("
                interface_name,
                FLOOR(UNIX_TIMESTAMP(recorded_at) / ?) * ? AS bucket_ts,
                ROUND(AVG(rx_bps)) AS rx_bps,
                ROUND(AVG(tx_bps)) AS tx_bps,
                MAX(rx_bps) AS max_rx_bps,
                MAX(tx_bps) AS max_tx_bps,
                ROUND(AVG(rx_pps)) AS rx_pps,
                ROUND(AVG(tx_pps)) AS tx_pps
            ", [$bucketSec, $bucketSec])
            ->where('device_id', $device->id)
            ->where('recorded_at', '>=', $since);

        if ($interfaces !== null && !empty($interfaces)) {
            $query->whereIn('interface_name', $interfaces);
        }

        $rows = $query
            ->groupBy('interface_name', 'bucket_ts')
            ->orderBy('bucket_ts', 'asc')
            ->get();

        // Build unified timeline buckets and per-interface summary stats
        $buckets = [];
        $statsAcc = [];

        foreach ($rows as $row) {
            $ts    = (int)$row->bucket_ts;
            $iface = (string)$row->interface_name;
            $rxBps = (int)$row->rx_bps;
            $txBps = (int)$row->tx_bps;
            $maxRx = (int)$row->max_rx_bps;
            $maxTx = (int)$row->max_tx_bps;
            $rxPps = (int)$row->rx_pps;
            $txPps = (int)$row->tx_pps;

            if (!isset($buckets[$ts])) {
                $dt = Carbon::createFromTimestamp($ts, 'Asia/Jakarta');
                $buckets[$ts] = [
                    'timestamp'  => $dt->toIso8601String(),
                    'label'      => $dt->format($config['format']),
                    'full_time'  => $dt->format('Y-m-d H:i') . ' WIB',
                    'interfaces' => [],
                ];
            }

            $buckets[$ts]['interfaces'][$iface] = [
                'rx_bps'    => $rxBps,
                'tx_bps'    => $txBps,
                'total_bps' => $rxBps + $txBps,
                'rx_pps'    => $rxPps,
                'tx_pps'    => $txPps,
            ];

            if (!isset($statsAcc[$iface])) {
                $statsAcc[$iface] = [
                    'count'          => 0,
                    'sum_rx_bps'     => 0,
                    'sum_tx_bps'     => 0,
                    'peak_rx_bps'    => 0,
                    'peak_tx_bps'    => 0,
                    'peak_total_bps' => 0,
                    'current_rx_bps' => 0,
                    'current_tx_bps' => 0,
                    'current_rx_pps' => 0,
                    'current_tx_pps' => 0,
                ];
            }

            $acc = &$statsAcc[$iface];
            $acc['count']++;
            $acc['sum_rx_bps']     += $rxBps;
            $acc['sum_tx_bps']     += $txBps;
            $acc['peak_rx_bps']     = max($acc['peak_rx_bps'], $maxRx);
            $acc['peak_tx_bps']     = max($acc['peak_tx_bps'], $maxTx);
            $acc['peak_total_bps']  = max($acc['peak_total_bps'], $rxBps + $txBps);
            $acc['current_rx_bps']  = $rxBps;
            $acc['current_tx_bps']  = $txBps;
            $acc['current_rx_pps']  = $rxPps;
            $acc['current_tx_pps']  = $txPps;
            unset($acc);
        }

        ksort($buckets);

        $stats = [];
        foreach ($statsAcc as $iface => $acc) {
            $cnt = max(1, $acc['count']);
            $avgRx = (int)round($acc['sum_rx_bps'] / $cnt);
            $avgTx = (int)round($acc['sum_tx_bps'] / $cnt);
            $stats[$iface] = [
                'current_rx_bps'    => $acc['current_rx_bps'],
                'current_tx_bps'    => $acc['current_tx_bps'],
                'current_total_bps' => $acc['current_rx_bps'] + $acc['current_tx_bps'],
                'peak_rx_bps'       => $acc['peak_rx_bps'],
                'peak_tx_bps'       => $acc['peak_tx_bps'],
                'peak_total_bps'    => $acc['peak_total_bps'],
                'avg_rx_bps'        => $avgRx,
                'avg_tx_bps'        => $avgTx,
                'avg_total_bps'     => $avgRx + $avgTx,
                'current_rx_pps'    => $acc['current_rx_pps'],
                'current_tx_pps'    => $acc['current_tx_pps'],
            ];
        }

        return [
            'device_id'            => $device->id,
            'range'                => $range,
            'bucket_seconds'       => $bucketSec,
            'retention_days'       => self::RETENTION_DAYS,
            'available_interfaces' => $availableInterfaces,
            'series'               => array_values($buckets),
            'stats'                => $stats,
            'polled_at'            => now()->setTimezone('Asia/Jakarta')->toIso8601String(),
        ];
    }
}
