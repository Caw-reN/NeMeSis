<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('vps_metrics') && !Schema::hasColumn('vps_metrics', 'cpu_cores')) {
            Schema::table('vps_metrics', function (Blueprint $table) {
                $table->unsignedSmallInteger('cpu_cores')->nullable()->after('cpu_idle');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('vps_metrics') && Schema::hasColumn('vps_metrics', 'cpu_cores')) {
            Schema::table('vps_metrics', function (Blueprint $table) {
                $table->dropColumn('cpu_cores');
            });
        }
    }
};
