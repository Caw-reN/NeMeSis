<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class MikrotikQueueMode extends Model
{
    protected $fillable = [
        'device_id',
        'name',
        'description',
        'color',
        'is_active',
        'last_applied_at',
        'last_applied_by',
    ];

    protected $casts = [
        'is_active'       => 'boolean',
        'last_applied_at' => 'datetime',
    ];

    public function device(): BelongsTo
    {
        return $this->belongsTo(Device::class);
    }

    public function items(): HasMany
    {
        return $this->hasMany(MikrotikQueueModeItem::class, 'queue_mode_id')->orderBy('queue_type')->orderBy('queue_name');
    }

    public function appliedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'last_applied_by');
    }
}

