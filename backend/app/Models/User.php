<?php

namespace App\Models;

use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;

#[Fillable(['name', 'username', 'email', 'password', 'role_id', 'is_active', 'last_login_at'])]
#[Hidden(['password', 'remember_token'])]
class User extends Authenticatable
{
    /** @use HasFactory<UserFactory> */
    use HasApiTokens, HasFactory, Notifiable;

    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'last_login_at'     => 'datetime',
            'is_active'         => 'boolean',
            'password'          => 'hashed',
        ];
    }

    public function role(): BelongsTo
    {
        return $this->belongsTo(Role::class);
    }

    public function isAdmin(): bool
    {
        return (bool) $this->role?->is_system;
    }

    public function getPermissions(): array
    {
        if (!$this->role) {
            return [];
        }
        return $this->role->effectivePermissions();
    }

    public function hasPermission(string $permission): bool
    {
        if (!$this->is_active) {
            return false;
        }

        return $this->role?->hasPermission($permission) ?? false;
    }

    public function hasAnyPermission(array $permissions): bool
    {
        if (!$this->is_active) {
            return false;
        }

        if ($this->isAdmin()) {
            return true;
        }

        $effective = $this->getPermissions();
        foreach ($permissions as $perm) {
            if (in_array($perm, $effective, true)) {
                return true;
            }
        }
        return false;
    }

    public function toAuthPayload(): array
    {
        $this->loadMissing('role');

        return [
            'id'            => $this->id,
            'name'          => $this->name,
            'username'      => $this->username,
            'email'         => $this->email,
            'is_active'     => (bool) $this->is_active,
            'last_login_at' => $this->last_login_at?->copy()->setTimezone('Asia/Jakarta')->format('d M Y H:i'),
            'role'          => $this->role ? [
                'id'        => $this->role->id,
                'name'      => $this->role->name,
                'slug'      => $this->role->slug,
                'color'     => $this->role->color ?? 'zinc',
                'is_system' => (bool) $this->role->is_system,
            ] : null,
            'permissions'   => $this->getPermissions(),
        ];
    }
}
