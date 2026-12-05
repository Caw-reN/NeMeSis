<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('mikrotik_queue_modes', function (Blueprint $table) {
            $table->id();
            $table->foreignId('device_id')->constrained('devices')->cascadeOnDelete();
            $table->string('name', 100);
            $table->text('description')->nullable();
            $table->string('color', 20)->default('indigo');
            $table->boolean('is_active')->default(false);
            $table->timestamp('last_applied_at')->nullable();
            $table->foreignId('last_applied_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->unique(['device_id', 'name'], 'mk_qmode_device_name_uniq');
            $table->index(['device_id', 'is_active'], 'mk_qmode_device_active_idx');
        });

        Schema::create('mikrotik_queue_mode_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('queue_mode_id')->constrained('mikrotik_queue_modes')->cascadeOnDelete();
            $table->enum('queue_type', ['tree', 'simple'])->default('tree');
            $table->string('queue_name', 150);
            $table->string('parent_or_target', 150)->nullable();
            $table->string('priority', 16)->default('8');
            $table->string('limit_at', 50)->default('0');
            $table->string('max_limit', 50)->default('0');
            $table->timestamps();

            $table->unique(['queue_mode_id', 'queue_type', 'queue_name'], 'mk_qmode_item_uniq');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('mikrotik_queue_mode_items');
        Schema::dropIfExists('mikrotik_queue_modes');
    }
};

