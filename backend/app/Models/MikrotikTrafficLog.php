<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class MikrotikTrafficLog extends Model
{
    public $timestamps = false;

    protected $fillable = [
        'device_id',
        'interface_name',
        'rx_bps',
        'tx_bps',
        'rx_pps',
        'tx_pps',
        'recorded_at',
    ];

    protected $casts = [
        'rx_bps'      => 'integer',
        'tx_bps'      => 'integer',
        'rx_pps'      => 'integer',
        'tx_pps'      => 'integer',
        'recorded_at' => 'datetime',
    ];

    public function device(): BelongsTo
    {
        return $this->belongsTo(Device::class);
    }
}
