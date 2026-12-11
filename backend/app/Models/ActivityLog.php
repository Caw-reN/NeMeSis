<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Facades\Log;

class ActivityLog extends Model
{
    protected $fillable = [
        'user_id',
        'actor_name',
        'actor_username',
        'actor_role',
        'device_id',
        'category',
        'category_label',
        'action',
        'level',
        'target',
        'detail',
        'ip_address',
        'user_agent',
        'http_method',
        'endpoint',
        'metadata',
    ];

    protected $casts = [
        'metadata' => 'array',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function device(): BelongsTo
    {
        return $this->belongsTo(Device::class);
    }

    /**
     * Map Indonesian/human category labels to normalized filter keys.
     */
    public static function normalizeCategory(string $categoryLabel): string
    {
        $lower = mb_strtolower(trim($categoryLabel));

        return match (true) {
            str_contains($lower, 'autentikasi') || str_contains($lower, 'keamanan') || str_contains($lower, 'auth') => 'auth',
            str_contains($lower, 'konfigurasi') || str_contains($lower, 'terminal') || str_contains($lower, 'config') => 'config',
            str_contains($lower, 'queue') => 'queue',
            str_contains($lower, 'topolog') => 'topology',
            str_contains($lower, 'role') => 'role',
            str_contains($lower, 'user') || str_contains($lower, 'akun') => 'user',
            str_contains($lower, 'pengaturan') || str_contains($lower, 'setting') => 'setting',
            str_contains($lower, 'perangkat') || str_contains($lower, 'device') || str_contains($lower, 'tipe') => 'device',
            default => 'system',
        };
    }

    /**
     * Infer default log level from action text / icon if not explicitly specified.
     */
    public static function inferLevel(string $action, ?string $icon = null): string
    {
        $lower = mb_strtolower($action);

        if (str_contains($lower, 'reboot') || str_contains($lower, 'terminal') || str_contains($lower, 'bulk')) {
            return 'critical';
        }
        if (str_contains($lower, 'gagal') || str_contains($lower, 'ditolak') || str_contains($lower, 'error')) {
            return 'error';
        }
        if (str_contains($lower, 'hapus') || str_contains($lower, 'nonaktif') || str_contains($lower, 'reset')) {
            return 'warning';
        }
        if (str_contains($lower, 'berhasil') || str_contains($lower, 'tambah') || str_contains($lower, 'buat') || str_contains($lower, 'terapkan') || str_contains($lower, 'switch')) {
            return 'success';
        }

        return 'info';
    }

    /**
     * Extract client IP and readable device/browser summary from the current HTTP request.
     */
    public static function requestContext(): array
    {
        try {
            if (!app()->bound('request')) {
                return ['ip' => null, 'ua_summary' => null, 'ua_raw' => null, 'method' => null, 'endpoint' => null];
            }

            $req = request();
            $forwarded = $req->header('X-Forwarded-For');
            $ip = $forwarded ? trim(explode(',', $forwarded)[0]) : $req->ip();
            $uaRaw = (string) $req->userAgent();

            return [
                'ip'         => $ip ?: null,
                'ua_summary' => self::summarizeUserAgent($uaRaw),
                'ua_raw'     => $uaRaw !== '' ? mb_substr($uaRaw, 0, 500) : null,
                'method'     => $req->method(),
                'endpoint'   => '/' . ltrim($req->path(), '/'),
            ];
        } catch (\Throwable) {
            return ['ip' => null, 'ua_summary' => null, 'ua_raw' => null, 'method' => null, 'endpoint' => null];
        }
    }

    public static function summarizeUserAgent(string $ua): ?string
    {
        if (trim($ua) === '') {
            return null;
        }

        $browser = match (true) {
            str_contains($ua, 'Edg/')                               => 'Edge',
            str_contains($ua, 'OPR/') || str_contains($ua, 'Opera') => 'Opera',
            str_contains($ua, 'Chrome/')                            => 'Chrome',
            str_contains($ua, 'Firefox/')                           => 'Firefox',
            str_contains($ua, 'Safari/')                            => 'Safari',
            str_contains($ua, 'curl/')                              => 'cURL',
            default                                                 => 'Browser/API',
        };

        $os = match (true) {
            str_contains($ua, 'Android')   => 'Android',
            str_contains($ua, 'iPhone')    => 'iPhone (iOS)',
            str_contains($ua, 'iPad')      => 'iPad (iOS)',
            str_contains($ua, 'Windows')   => 'Windows',
            str_contains($ua, 'Macintosh') => 'macOS',
            str_contains($ua, 'Linux')     => 'Linux',
            default                        => 'Unknown OS',
        };

        return "{$browser} · {$os}";
    }

    /**
     * Persist an activity log safely (never throws so user actions are never blocked).
     */
    public static function record(
        ?User $user,
        string $categoryLabel,
        string $action,
        ?string $target = null,
        ?string $detail = null,
        ?string $level = null,
        ?int $deviceId = null,
        ?array $metadata = null,
        ?string $category = null
    ): ?self {
        try {
            $user?->loadMissing('role');
            $ctx = self::requestContext();

            $meta = is_array($metadata) ? $metadata : [];
            if (!empty($ctx['ua_raw']) && !isset($meta['user_agent_raw'])) {
                $meta['user_agent_raw'] = $ctx['ua_raw'];
            }

            return self::create([
                'user_id'        => $user?->id,
                'actor_name'     => $user?->name ?? 'System',
                'actor_username' => $user?->username,
                'actor_role'     => $user?->role?->name,
                'device_id'      => $deviceId,
                'category'       => $category ?: self::normalizeCategory($categoryLabel),
                'category_label' => $categoryLabel,
                'action'         => $action,
                'level'          => $level ?: self::inferLevel($action),
                'target'         => $target,
                'detail'         => $detail,
                'ip_address'     => $ctx['ip'],
                'user_agent'     => $ctx['ua_summary'],
                'http_method'    => $ctx['method'],
                'endpoint'       => $ctx['endpoint'],
                'metadata'       => !empty($meta) ? $meta : null,
            ]);
        } catch (\Throwable $e) {
            Log::warning('ActivityLog::record failed: ' . $e->getMessage());
            return null;
        }
    }
}
