<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Role;
use App\Services\AuditNotificationService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class RoleController extends Controller
{
    public function permissions(): JsonResponse
    {
        return response()->json([
            'permissions' => Role::ALL_PERMISSIONS,
            'colors'      => Role::VALID_COLORS,
        ]);
    }

    public function index(): JsonResponse
    {
        $roles = Role::withCount('users')
            ->orderByDesc('is_system')
            ->orderBy('name')
            ->get()
            ->map(fn (Role $r) => [
                'id'          => $r->id,
                'name'        => $r->name,
                'slug'        => $r->slug,
                'description' => $r->description,
                'color'       => $r->color ?? 'zinc',
                'permissions' => $r->effectivePermissions(),
                'is_system'   => (bool) $r->is_system,
                'users_count' => (int) $r->users_count,
            ]);

        return response()->json([
            'roles'       => $roles,
            'permissions' => Role::ALL_PERMISSIONS,
            'colors'      => Role::VALID_COLORS,
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $validPermKeys = Role::permissionKeys();

        $validated = $request->validate([
            'name'          => ['required', 'string', 'max:80', 'unique:roles,name'],
            'description'   => ['nullable', 'string', 'max:255'],
            'color'         => ['nullable', 'string', Rule::in(Role::VALID_COLORS)],
            'permissions'   => ['required', 'array', 'min:1'],
            'permissions.*' => ['string', Rule::in($validPermKeys)],
        ], [
            'name.unique'      => 'Nama role sudah ada.',
            'permissions.min'  => 'Pilih minimal 1 izin untuk role ini.',
        ]);

        $baseSlug = Str::slug($validated['name']) ?: 'role';
        $slug = $baseSlug;
        $i = 2;
        while (Role::where('slug', $slug)->exists()) {
            $slug = "{$baseSlug}-{$i}";
            $i++;
        }

        $perms = array_values(array_unique($validated['permissions']));

        $role = Role::create([
            'name'        => trim($validated['name']),
            'slug'        => $slug,
            'description' => isset($validated['description']) ? trim((string) $validated['description']) : null,
            'color'       => $validated['color'] ?? 'indigo',
            'permissions' => $perms,
            'is_system'   => false,
        ]);

        AuditNotificationService::notify(
            $request->user(),
            'Manajemen Role',
            'Buat Custom Role Baru',
            $role->name,
            count($perms) . ' izin: ' . implode(', ', $perms),
            '🛡️'
        );

        return response()->json([
            'message' => "Role '{$role->name}' berhasil dibuat.",
            'role'    => $role,
        ], 201);
    }

    public function update(Request $request, Role $role): JsonResponse
    {
        if ($role->is_system) {
            return response()->json([
                'message' => 'Role sistem Administrator tidak dapat diubah izinnya.',
            ], 422);
        }

        $validPermKeys = Role::permissionKeys();

        $validated = $request->validate([
            'name'          => ['required', 'string', 'max:80', Rule::unique('roles', 'name')->ignore($role->id)],
            'description'   => ['nullable', 'string', 'max:255'],
            'color'         => ['nullable', 'string', Rule::in(Role::VALID_COLORS)],
            'permissions'   => ['required', 'array', 'min:1'],
            'permissions.*' => ['string', Rule::in($validPermKeys)],
        ]);

        $perms = array_values(array_unique($validated['permissions']));

        $role->update([
            'name'        => trim($validated['name']),
            'description' => isset($validated['description']) ? trim((string) $validated['description']) : null,
            'color'       => $validated['color'] ?? $role->color,
            'permissions' => $perms,
        ]);

        AuditNotificationService::notify(
            $request->user(),
            'Manajemen Role',
            'Update Custom Role',
            $role->name,
            count($perms) . ' izin: ' . implode(', ', $perms),
            '🛡️'
        );

        return response()->json([
            'message' => "Role '{$role->name}' berhasil diperbarui.",
            'role'    => $role,
        ]);
    }

    public function destroy(Request $request, Role $role): JsonResponse
    {
        if ($role->is_system) {
            return response()->json([
                'message' => 'Role sistem Administrator tidak dapat dihapus.',
            ], 422);
        }

        $userCount = $role->users()->count();
        if ($userCount > 0) {
            return response()->json([
                'message' => "Role '{$role->name}' masih digunakan oleh {$userCount} user. Pindahkan user tersebut ke role lain terlebih dahulu.",
            ], 422);
        }

        $roleName = $role->name;
        $role->delete();

        AuditNotificationService::notify(
            $request->user(),
            'Manajemen Role',
            'Hapus Custom Role',
            $roleName,
            'Role dihapus dari sistem.',
            '🗑️'
        );

        return response()->json([
            'message' => "Role '{$roleName}' berhasil dihapus.",
        ]);
    }
}

