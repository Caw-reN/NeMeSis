<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // 1. Create dedicated activity_logs table for all user, auth, config, and system audit events
        Schema::create('activity_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('actor_name', 120)->default('System');
            $table->string('actor_username', 80)->nullable();
            $table->string('actor_role', 80)->nullable();
            $table->foreignId('device_id')->nullable()->constrained('devices')->nullOnDelete();
            $table->string('category', 40)->index();       // auth, device, config, queue, topology, user, role, setting, system
            $table->string('category_label', 80);          // Autentikasi, Perangkat, Konfigurasi Perangkat, etc.
            $table->string('action', 160);                 // Login Berhasil, Switch Mode Queue, Reboot Perangkat, etc.
            $table->string('level', 20)->default('info')->index(); // info, success, warning, error, critical
            $table->string('target', 255)->nullable();
            $table->text('detail')->nullable();
            $table->string('ip_address', 45)->nullable()->index();
            $table->string('user_agent', 255)->nullable();
            $table->string('http_method', 10)->nullable();
            $table->string('endpoint', 255)->nullable();
            $table->json('metadata')->nullable();
            $table->timestamps();

            $table->index('created_at');
            $table->index(['category', 'created_at']);
            $table->index(['user_id', 'created_at']);
            $table->index(['device_id', 'created_at']);
        });

        // 2. Relax device_logs.event_type from strict ENUM to VARCHAR(40)
        //    so Go worker alerts ('alert', etc.) are stored reliably without truncation errors.
        if (DB::getDriverName() === 'mysql') {
            DB::statement("ALTER TABLE device_logs MODIFY COLUMN event_type VARCHAR(40) NOT NULL");
        }

        // 3. Backfill historical config_change logs from device_logs into activity_logs
        //    so no past configuration history is lost in the unified log view.
        if (Schema::hasTable('device_logs')) {
            $historical = DB::table('device_logs as dl')
                ->leftJoin('users as u', 'u.id', '=', 'dl.user_id')
                ->leftJoin('roles as r', 'r.id', '=', 'u.role_id')
                ->leftJoin('devices as d', 'd.id', '=', 'dl.device_id')
                ->where('dl.event_type', 'config_change')
                ->select([
                    'dl.device_id',
                    'dl.user_id',
                    'dl.message',
                    'dl.metadata',
                    'dl.created_at',
                    'dl.updated_at',
                    'u.name as user_name',
                    'u.username as user_username',
                    'r.name as role_name',
                    'd.name as device_name',
                    'd.ip_address as device_ip',
                ])
                ->orderBy('dl.id')
                ->get();

            $batch = [];
            foreach ($historical as $row) {
                $meta = $row->metadata ? json_decode($row->metadata, true) : null;
                $isQueue = is_array($meta) && in_array($meta['type'] ?? '', ['queue_mode_switch', 'single_queue_update'], true);
                $target = $row->device_name
                    ? ($row->device_ip ? "{$row->device_name} ({$row->device_ip})" : $row->device_name)
                    : null;

                $batch[] = [
                    'user_id'        => $row->user_id,
                    'actor_name'     => $row->user_name ?: 'System',
                    'actor_username' => $row->user_username,
                    'actor_role'     => $row->role_name,
                    'device_id'      => $row->device_id,
                    'category'       => $isQueue ? 'queue' : 'config',
                    'category_label' => $isQueue ? 'MikroTik Queue' : 'Konfigurasi Perangkat',
                    'action'         => $isQueue ? 'Perubahan Queue MikroTik' : 'Konfigurasi Perangkat',
                    'level'          => 'info',
                    'target'         => $target,
                    'detail'         => $row->message,
                    'ip_address'     => null,
                    'user_agent'     => null,
                    'http_method'    => null,
                    'endpoint'       => null,
                    'metadata'       => $row->metadata,
                    'created_at'     => $row->created_at,
                    'updated_at'     => $row->updated_at,
                ];
            }

            foreach (array_chunk($batch, 200) as $chunk) {
                DB::table('activity_logs')->insert($chunk);
            }
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('activity_logs');
    }
};
