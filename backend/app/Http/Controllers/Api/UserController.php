<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Role;
use App\Models\User;
use App\Services\AuditNotificationService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class UserController extends Controller
{
    public function index(): JsonResponse
    {
        $users = User::with('role')
            ->orderByDesc('is_active')
            ->orderBy('name')
            ->get()
            ->map(fn (User $u) => [
                'id'            => $u->id,
                'name'          => $u->name,
                'username'      => $u->username,
                'email'         => $u->email,
                'is_active'     => (bool) $u->is_active,
                'role_id'       => $u->role_id,
                'role'          => $u->role ? [
                    'id'        => $u->role->id,
                    'name'      => $u->role->name,
                    'slug'      => $u->role->slug,
                    'color'     => $u->role->color ?? 'zinc',
                    'is_system' => (bool) $u->role->is_system,
                ] : null,
                'last_login_at' => $u->last_login_at?->copy()->setTimezone('Asia/Jakarta')->format('d M Y H:i'),
                'last_login_human' => $u->last_login_at?->diffForHumans(),
                'created_at'    => $u->created_at?->copy()->setTimezone('Asia/Jakarta')->format('d M Y'),
            ]);

        return response()->json(['users' => $users]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name'      => ['required', 'string', 'max:120'],
            'username'  => ['required', 'string', 'min:3', 'max:64', 'regex:/^[a-zA-Z0-9._-]+$/', 'unique:users,username'],
            'password'  => ['required', 'string', 'min:6'],
            'role_id'   => ['required', 'integer', 'exists:roles,id'],
            'is_active' => ['sometimes', 'boolean'],
        ], [
            'username.regex'  => 'Username hanya boleh berisi huruf, angka, titik, garis bawah, atau tanda hubung.',
            'username.unique' => 'Username sudah digunakan oleh user lain.',
        ]);

        $user = User::create([
            'name'      => trim($validated['name']),
            'username'  => strtolower(trim($validated['username'])),
            'password'  => $validated['password'],
            'role_id'   => $validated['role_id'],
            'is_active' => $validated['is_active'] ?? true,
        ]);
        $user->load('role');

        AuditNotificationService::notify(
            $request->user(),
            'Manajemen User',
            'Tambah User Baru',
            "{$user->name} (@{$user->username})",
            'Role: ' . ($user->role?->name ?? '-') . ' · Status: ' . ($user->is_active ? 'Aktif' : 'Nonaktif'),
            '👤'
        );

        return response()->json([
            'message' => "User '{$user->username}' berhasil dibuat.",
            'user'    => $user->toAuthPayload(),
        ], 201);
    }

    public function update(Request $request, User $user): JsonResponse
    {
        $actor = $request->user();
        $isSelf = $actor->id === $user->id;

        $validated = $request->validate([
            'name'      => ['required', 'string', 'max:120'],
            'username'  => [
                'required', 'string', 'min:3', 'max:64', 'regex:/^[a-zA-Z0-9._-]+$/',
                Rule::unique('users', 'username')->ignore($user->id),
            ],
            'password'  => ['nullable', 'string', 'min:6'],
            'role_id'   => ['required', 'integer', 'exists:roles,id'],
            'is_active' => ['sometimes', 'boolean'],
        ], [
            'username.regex'  => 'Username hanya boleh berisi huruf, angka, titik, garis bawah, atau tanda hubung.',
            'username.unique' => 'Username sudah digunakan oleh user lain.',
        ]);

        $newRole = Role::find($validated['role_id']);

        if ($isSelf) {
            if (array_key_exists('is_active', $validated) && !$validated['is_active']) {
                return response()->json([
                    'message' => 'Anda tidak dapat menonaktifkan akun Anda sendiri.',
                ], 422);
            }
            if ($user->isAdmin() && !$newRole?->is_system) {
                return response()->json([
                    'message' => 'Anda tidak dapat mencabut role Administrator dari akun Anda sendiri.',
                ], 422);
            }
        }

        // Prevent removing the last active Administrator
        if ($user->isAdmin() && (!$newRole?->is_system || (array_key_exists('is_active', $validated) && !$validated['is_active']))) {
            $otherActiveAdmins = User::where('id', '!=', $user->id)
                ->where('is_active', true)
                ->whereHas('role', fn ($q) => $q->where('is_system', true))
                ->count();
            if ($otherActiveAdmins === 0) {
                return response()->json([
                    'message' => 'Minimal harus ada 1 akun Administrator yang aktif di sistem.',
                ], 422);
            }
        }

        $oldRoleName = $user->role?->name ?? '-';
        $passwordChanged = !empty($validated['password']);

        $updateData = [
            'name'      => trim($validated['name']),
            'username'  => strtolower(trim($validated['username'])),
            'role_id'   => $validated['role_id'],
            'is_active' => $validated['is_active'] ?? $user->is_active,
        ];
        if ($passwordChanged) {
            $updateData['password'] = $validated['password'];
        }

        $user->update($updateData);
        $user->load('role');

        // If disabled, immediately revoke all active Sanctum tokens
        if (!$user->is_active) {
            $user->tokens()->delete();
        }

        $details = ["Role: {$oldRoleName} → " . ($user->role?->name ?? '-')];
        if ($passwordChanged) {
            $details[] = 'Password direset';
        }
        $details[] = 'Status: ' . ($user->is_active ? 'Aktif' : 'Nonaktif');

        AuditNotificationService::notify(
            $actor,
            'Manajemen User',
            'Update Data User',
            "{$user->name} (@{$user->username})",
            implode(' · ', $details),
            '✏️'
        );

        return response()->json([
            'message' => "User '{$user->username}' berhasil diperbarui.",
            'user'    => $user->toAuthPayload(),
        ]);
    }

    public function toggleActive(Request $request, User $user): JsonResponse
    {
        $actor = $request->user();
        if ($actor->id === $user->id) {
            return response()->json([
                'message' => 'Anda tidak dapat menonaktifkan akun Anda sendiri.',
            ], 422);
        }

        $nextActive = !$user->is_active;

        if (!$nextActive && $user->isAdmin()) {
            $otherActiveAdmins = User::where('id', '!=', $user->id)
                ->where('is_active', true)
                ->whereHas('role', fn ($q) => $q->where('is_system', true))
                ->count();
            if ($otherActiveAdmins === 0) {
                return response()->json([
                    'message' => 'Minimal harus ada 1 akun Administrator yang aktif.',
                ], 422);
            }
        }

        $user->update(['is_active' => $nextActive]);
        if (!$nextActive) {
            $user->tokens()->delete();
        }

        AuditNotificationService::notify(
            $actor,
            'Manajemen User',
            $nextActive ? 'Aktifkan Akun User' : 'Nonaktifkan Akun User',
            "{$user->name} (@{$user->username})",
            $nextActive ? 'Akun kembali dapat login ke NMS.' : 'Akun dinonaktifkan dan sesi login dicabut.',
            $nextActive ? '✅' : '⛔'
        );

        return response()->json([
            'message'   => $nextActive ? "Akun '@{$user->username}' diaktifkan." : "Akun '@{$user->username}' dinonaktifkan.",
            'is_active' => $nextActive,
        ]);
    }

    public function destroy(Request $request, User $user): JsonResponse
    {
        $actor = $request->user();
        if ($actor->id === $user->id) {
            return response()->json([
                'message' => 'Anda tidak dapat menghapus akun Anda sendiri.',
            ], 422);
        }

        if ($user->isAdmin()) {
            $otherAdmins = User::where('id', '!=', $user->id)
                ->where('is_active', true)
                ->whereHas('role', fn ($q) => $q->where('is_system', true))
                ->count();
            if ($otherAdmins === 0) {
                return response()->json([
                    'message' => 'Tidak dapat menghapus satu-satunya akun Administrator aktif.',
                ], 422);
            }
        }

        $targetLabel = "{$user->name} (@{$user->username})";
        $roleName    = $user->role?->name ?? '-';
        $user->tokens()->delete();
        $user->delete();

        AuditNotificationService::notify(
            $actor,
            'Manajemen User',
            'Hapus User',
            $targetLabel,
            "Role sebelumnya: {$roleName}",
            '🗑️'
        );

        return response()->json([
            'message' => "User '{$targetLabel}' berhasil dihapus.",
        ]);
    }
}

