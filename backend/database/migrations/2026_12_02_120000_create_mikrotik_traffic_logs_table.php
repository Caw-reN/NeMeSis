<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('mikrotik_traffic_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('device_id')->constrained('devices')->cascadeOnDelete();
            $table->string('interface_name', 100);
            $table->unsignedBigInteger('rx_bps')->default(0)->comment('Receive bits per second');
            $table->unsignedBigInteger('tx_bps')->default(0)->comment('Transmit bits per second');
            $table->unsignedInteger('rx_pps')->default(0)->comment('Receive packets per second');
            $table->unsignedInteger('tx_pps')->default(0)->comment('Transmit packets per second');
            $table->timestamp('recorded_at')->useCurrent();

            $table->index(['device_id', 'interface_name', 'recorded_at'], 'mk_traffic_dev_iface_time_idx');
            $table->index('recorded_at', 'mk_traffic_recorded_at_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('mikrotik_traffic_logs');
    }
};
