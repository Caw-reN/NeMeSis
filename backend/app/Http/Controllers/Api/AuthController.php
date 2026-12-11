<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\User;
use App\Services\AuditNotificationService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\ValidationException;

class AuthController extends Controller
{
    /**
     * POST /api/auth/login
     * Authenticates via username (or email fallback) + password and returns Sanctum token + role/permissions.
     */
    public function login(Request $request): JsonResponse
    {
        $request->validate([
            'username' => ['required', 'string'],
            'password' => ['required', 'string'],
        ]);

        $loginInput = trim((string) $request->input('username'));

        $user = User::with('role')
            ->where('username', $loginInput)
            ->orWhere('email', $loginInput)
            ->first();

        if (!$user || !Hash::check($request->password, $user->password)) {
            $deviceInfo = $this->summarizeUserAgent((string) $request->userAgent());
            ActivityLog::record(
                user: $user,
                categoryLabel: 'Autentikasi',
                action: 'Login Gagal',
                target: $loginInput,
                detail: "Percobaan login gagal (username atau password salah). Perangkat: {$deviceInfo}",
                level: 'warning',
                metadata: ['attempted_username' => $loginInput],
                category: 'auth',
            );

            throw ValidationException::withMessages([
                'username' => ['Username atau password salah.'],
            ]);
        }

        if (!$user->is_active) {
            $deviceInfo = $this->summarizeUserAgent((string) $request->userAgent());
            ActivityLog::record(
                user: $user,
                categoryLabel: 'Autentikasi',
                action: 'Login Ditolak (Akun Nonaktif)',
                target: "@{$user->username}",
                detail: "Percobaan login pada akun nonaktif. Perangkat: {$deviceInfo}",
                level: 'warning',
                category: 'auth',
            );

            return response()->json([
                'message' => 'Akun Anda sedang dinonaktifkan oleh Administrator.',
            ], 403);
        }

        $user->forceFill(['last_login_at' => now()])->save();

        $token = $user->createToken('nms-api-token')->plainTextToken;

        $forwardedFor = $request->header('X-Forwarded-For');
        $clientIp = $forwardedFor
            ? trim(explode(',', $forwardedFor)[0])
            : ($request->ip() ?: 'unknown');
        $deviceInfo = $this->summarizeUserAgent((string) $request->userAgent());

        AuditNotificationService::notify(
            $user,
            'Autentikasi',
            'Login Berhasil',
            $clientIp,
            "Perangkat: {$deviceInfo}",
            '🔑'
        );

        return response()->json([
            'token' => $token,
            'user'  => $user->toAuthPayload(),
        ]);
    }

    /**
     * Extract a concise, readable browser/OS summary from the User-Agent string.
     */
    private function summarizeUserAgent(string $ua): string
    {
        if (trim($ua) === '') {
            return 'Unknown Device';
        }

        $browser = match (true) {
            str_contains($ua, 'Edg/')     => 'Edge',
            str_contains($ua, 'OPR/') || str_contains($ua, 'Opera') => 'Opera',
            str_contains($ua, 'Chrome/')  => 'Chrome',
            str_contains($ua, 'Firefox/') => 'Firefox',
            str_contains($ua, 'Safari/')  => 'Safari',
            default                       => 'Browser/API',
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
     * POST /api/auth/logout
     * Revoke the current token.
     */
    public function logout(Request $request): JsonResponse
    {
        $user = $request->user();
        $deviceInfo = $this->summarizeUserAgent((string) $request->userAgent());

        if ($user) {
            ActivityLog::record(
                user: $user,
                categoryLabel: 'Autentikasi',
                action: 'Logout',
                target: "@{$user->username}",
                detail: "User keluar dari sesi aplikasi. Perangkat: {$deviceInfo}",
                level: 'info',
                category: 'auth',
            );
        }

        $user?->currentAccessToken()?->delete();

        return response()->json(['message' => 'Logged out successfully.']);
    }

    /**
     * GET /api/auth/me
     * Get the currently authenticated user along with fresh role and permissions.
     */
    public function me(Request $request): JsonResponse
    {
        return response()->json($request->user()->toAuthPayload());
    }

    /**
     * POST /api/auth/change-password
     * Allow any active user to change their own password.
     */
    public function changePassword(Request $request): JsonResponse
    {
        $request->validate([
            'current_password' => ['required', 'string'],
            'new_password'     => ['required', 'string', 'min:6', 'confirmed'],
        ]);

        $user = $request->user();

        if (!Hash::check($request->current_password, $user->password)) {
            ActivityLog::record(
                user: $user,
                categoryLabel: 'Keamanan Akun',
                action: 'Ganti Password Gagal',
                target: "@{$user->username}",
                detail: 'Password saat ini yang dimasukkan tidak sesuai.',
                level: 'warning',
                category: 'auth',
            );

            throw ValidationException::withMessages([
                'current_password' => ['Password saat ini tidak sesuai.'],
            ]);
        }

        $user->update([
            'password' => $request->new_password,
        ]);

        AuditNotificationService::notify(
            $user,
            'Keamanan Akun',
            'Ganti Password Sendiri',
            "@{$user->username}",
            'User memperbarui password akunnya sendiri.',
            '🔐'
        );

        return response()->json([
            'message' => 'Password berhasil diperbarui.',
        ]);
    }
}
