<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Role extends Model
{
    public const ALL_PERMISSIONS = [
        [
            'key'         => 'monitoring.view',
            'group'       => 'Monitoring',
            'label'       => 'Lihat Monitoring & Dashboard',
            'description' => 'Melihat Dashboard, daftar & detail perangkat, grafik trafik, metrik, log, topologi, dan peta area.',
        ],
        [
            'key'         => 'devices.manage',
            'group'       => 'Perangkat',
            'label'       => 'Kelola Perangkat',
            'description' => 'Menambah, mengubah, menghapus, dan bulk-delete perangkat jaringan.',
        ],
        [
            'key'         => 'queue_modes.apply',
            'group'       => 'MikroTik Queue',
            'label'       => 'Switch Mode Queue',
            'description' => 'Melihat preview Before→After dan menerapkan (Switch) Mode Queue dari Dashboard maupun halaman router.',
        ],
        [
            'key'         => 'queue_modes.manage',
            'group'       => 'MikroTik Queue',
            'label'       => 'Kelola Mode & Edit Queue',
            'description' => 'Membuat, mengubah, duplikasi, menghapus profil Mode Queue, serta edit langsung queue (double-click).',
        ],
        [
            'key'         => 'device_config.manage',
            'group'       => 'Konfigurasi',
            'label'       => 'Konfigurasi Port & VLAN',
            'description' => 'Mengaktifkan/menonaktifkan port, mengganti nama port, serta mengatur, membuat, dan menghapus VLAN.',
        ],
        [
            'key'         => 'device_config.critical',
            'group'       => 'Konfigurasi',
            'label'       => 'Terminal & Reboot Perangkat',
            'description' => 'Mengakses Terminal CLI perangkat (SSH/RouterOS) dan melakukan Reboot perangkat.',
        ],
        [
            'key'         => 'topology.manage',
            'group'       => 'Peta & Topologi',
            'label'       => 'Edit Topology & Area Maps',
            'description' => 'Discover topologi, tambah/edit/hapus link & shape, simpan posisi node, serta kelola Area Maps.',
        ],
        [
            'key'         => 'settings.manage',
            'group'       => 'Sistem',
            'label'       => 'Pengaturan Sistem',
            'description' => 'Mengubah Telegram Bot, Queue Threshold, Target Ping Internet, dan kelola Tipe Perangkat.',
        ],
        [
            'key'         => 'users.manage',
            'group'       => 'Sistem',
            'label'       => 'Manajemen User & Role',
            'description' => 'Membuat/edit/hapus user, reset password, aktif/nonaktifkan akun, serta kelola Custom Role & izin.',
        ],
    ];

    public const VALID_COLORS = ['zinc', 'indigo', 'sky', 'emerald', 'amber', 'rose', 'purple'];

    protected $fillable = [
        'name',
        'slug',
        'description',
        'color',
        'permissions',
        'is_system',
    ];

    protected $casts = [
        'permissions' => 'array',
        'is_system'   => 'boolean',
    ];

    public static function permissionKeys(): array
    {
        return array_column(self::ALL_PERMISSIONS, 'key');
    }

    public function users(): HasMany
    {
        return $this->hasMany(User::class);
    }

    public function effectivePermissions(): array
    {
        if ($this->is_system) {
            return self::permissionKeys();
        }

        $perms = is_array($this->permissions) ? $this->permissions : [];
        return array_values(array_intersect($perms, self::permissionKeys()));
    }

    public function hasPermission(string $permission): bool
    {
        if ($this->is_system) {
            return true;
        }

        return in_array($permission, $this->effectivePermissions(), true);
    }
}

