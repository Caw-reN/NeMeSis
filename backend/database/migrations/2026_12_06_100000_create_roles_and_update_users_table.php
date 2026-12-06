<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('roles')) {
            Schema::create('roles', function (Blueprint $table) {
                $table->id();
                $table->string('name')->unique();
                $table->string('slug')->unique();
                $table->string('description')->nullable();
                $table->string('color', 30)->default('zinc');
                $table->json('permissions');
                $table->boolean('is_system')->default(false);
                $table->timestamps();
            });
        }

        // Seed 3 starter roles if not present
        $now = now();
        $allPermissions = [
            'monitoring.view',
            'devices.manage',
            'queue_modes.apply',
            'queue_modes.manage',
            'device_config.manage',
            'device_config.critical',
            'topology.manage',
            'settings.manage',
            'users.manage',
        ];

        $adminRoleId = DB::table('roles')->where('slug', 'admin')->value('id');
        if (!$adminRoleId) {
            $adminRoleId = DB::table('roles')->insertGetId([
                'name'        => 'Administrator',
                'slug'        => 'admin',
                'description' => 'Akses penuh ke seluruh fitur sistem, perangkat, dan manajemen user.',
                'color'       => 'zinc',
                'permissions' => json_encode($allPermissions),
                'is_system'   => true,
                'created_at'  => $now,
                'updated_at'  => $now,
            ]);
        }

        if (!DB::table('roles')->where('slug', 'operator')->exists()) {
            DB::table('roles')->insert([
                'name'        => 'Operator / Teknisi',
                'slug'        => 'operator',
                'description' => 'Dapat memantau jaringan, mengelola perangkat, switch & atur queue mode, konfigurasi port/VLAN, serta edit topologi.',
                'color'       => 'sky',
                'permissions' => json_encode([
                    'monitoring.view',
                    'devices.manage',
                    'queue_modes.apply',
                    'queue_modes.manage',
                    'device_config.manage',
                    'topology.manage',
                ]),
                'is_system'   => false,
                'created_at'  => $now,
                'updated_at'  => $now,
            ]);
        }

        if (!DB::table('roles')->where('slug', 'viewer')->exists()) {
            DB::table('roles')->insert([
                'name'        => 'Viewer',
                'slug'        => 'viewer',
                'description' => 'Hanya dapat melihat Dashboard, status perangkat, grafik trafik, dan peta topologi (Read-Only).',
                'color'       => 'emerald',
                'permissions' => json_encode([
                    'monitoring.view',
                ]),
                'is_system'   => false,
                'created_at'  => $now,
                'updated_at'  => $now,
            ]);
        }

        // Update users table
        Schema::table('users', function (Blueprint $table) {
            if (!Schema::hasColumn('users', 'username')) {
                $table->string('username', 64)->nullable()->after('name');
            }
            $table->string('email')->nullable()->change();
            if (!Schema::hasColumn('users', 'role_id')) {
                $table->foreignId('role_id')->nullable()->after('password')->constrained('roles')->nullOnDelete();
            }
            if (!Schema::hasColumn('users', 'is_active')) {
                $table->boolean('is_active')->default(true)->after('role_id');
            }
            if (!Schema::hasColumn('users', 'last_login_at')) {
                $table->timestamp('last_login_at')->nullable()->after('is_active');
            }
        });

        // Backfill existing users so legacy admin@nms.local becomes username = 'admin' with Administrator role
        $existingUsers = DB::table('users')->orderBy('id')->get();
        $usedUsernames = [];
        foreach ($existingUsers as $idx => $u) {
            $uname = $u->username;
            if (empty($uname)) {
                if ($u->email === 'admin@nms.local' || $idx === 0) {
                    $base = 'admin';
                } elseif (!empty($u->email) && str_contains($u->email, '@')) {
                    $base = Str::slug(explode('@', $u->email)[0], '_');
                } else {
                    $base = Str::slug($u->name ?: 'user', '_');
                }
                if ($base === '') {
                    $base = 'user' . $u->id;
                }
                $uname = $base;
                $suffix = 2;
                while (in_array($uname, $usedUsernames, true)) {
                    $uname = $base . $suffix++;
                }
            }
            $usedUsernames[] = $uname;

            DB::table('users')->where('id', $u->id)->update([
                'username'  => $uname,
                'role_id'   => $u->role_id ?: $adminRoleId,
                'is_active' => true,
            ]);
        }

        // Enforce NOT NULL + UNIQUE on username
        Schema::table('users', function (Blueprint $table) {
            $table->string('username', 64)->nullable(false)->unique()->change();
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            if (Schema::hasColumn('users', 'role_id')) {
                $table->dropConstrainedForeignId('role_id');
            }
            if (Schema::hasColumn('users', 'last_login_at')) {
                $table->dropColumn('last_login_at');
            }
            if (Schema::hasColumn('users', 'is_active')) {
                $table->dropColumn('is_active');
            }
            if (Schema::hasColumn('users', 'username')) {
                $table->dropUnique(['username']);
                $table->dropColumn('username');
            }
        });

        Schema::dropIfExists('roles');
    }
};

