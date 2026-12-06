<?php

namespace App\Services;

use App\Models\Setting;
use App\Models\User;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class AuditNotificationService
{
    /**
     * Send a standardized Telegram audit alert whenever a user performs
     * an action on a device or anywhere in NMS.
     *
     * Never throws — failures are silently logged so user actions are never blocked.
     */
    public static function notify(
        ?User $user,
        string $category,
        string $action,
        ?string $target = null,
        ?string $detail = null,
        string $icon = '🔔'
    ): void {
        try {
            $token  = Setting::where('key', 'telegram_bot_token')->value('value');
            $chatId = Setting::where('key', 'telegram_chat_id')->value('value');

            if (empty($token) || empty($chatId)) {
                return;
            }

            $user?->loadMissing('role');
            $actorName = $user?->name ?? 'System';
            $actorUser = $user?->username ? "@{$user->username}" : null;
            $actorRole = $user?->role?->name ?? null;

            $actorParts = [self::esc($actorName)];
            if ($actorUser) {
                $actorParts[0] .= ' (' . self::esc($actorUser) . ')';
            }
            if ($actorRole) {
                $actorParts[] = self::esc($actorRole);
            }
            $actorLine = implode(' · ', $actorParts);

            $timeWib = now()->setTimezone('Asia/Jakarta')->format('Y-m-d H:i:s') . ' WIB';

            $lines = [
                "{$icon} <b>[NEMESIS] " . self::esc($category) . '</b>',
                '',
                "👤 <b>Pelaku:</b> {$actorLine}",
                '📌 <b>Aksi:</b> ' . self::esc($action),
            ];

            if ($target !== null && trim($target) !== '') {
                $lines[] = '🎯 <b>Target:</b> <code>' . self::esc($target) . '</code>';
            }

            if ($detail !== null && trim($detail) !== '') {
                $lines[] = '📝 <b>Detail:</b> ' . self::esc($detail);
            }

            $lines[] = '⏰ <b>Waktu:</b> ' . self::esc($timeWib);

            Http::timeout(4)->post("https://api.telegram.org/bot{$token}/sendMessage", [
                'chat_id'                  => $chatId,
                'text'                     => implode("\n", $lines),
                'parse_mode'               => 'HTML',
                'disable_web_page_preview' => true,
            ]);
        } catch (\Throwable $e) {
            Log::warning('AuditNotificationService failed to send Telegram alert: ' . $e->getMessage());
        }
    }

    private static function esc(string $text): string
    {
        return htmlspecialchars($text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    }
}

