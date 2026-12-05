<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class MikrotikQueueModeItem extends Model
{
    protected $fillable = [
        'queue_mode_id',
        'queue_type',
        'queue_name',
        'parent_or_target',
        'priority',
        'limit_at',
        'max_limit',
    ];

    public function mode(): BelongsTo
    {
        return $this->belongsTo(MikrotikQueueMode::class, 'queue_mode_id');
    }
}

