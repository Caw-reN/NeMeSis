<?php

namespace App\Http\Controllers;

use App\Services\AuditNotificationService;
use Illuminate\Http\Request;

class SettingController extends Controller
{
    public function index()
    {
        return response()->json(\App\Models\Setting::pluck('value', 'key'));
    }

    public function store(Request $request)
    {
        $settings = $request->all();
        foreach ($settings as $key => $value) {
            \App\Models\Setting::updateOrCreate(
                ['key' => $key],
                ['value' => $value]
            );
        }

        $changedKeys = array_keys($settings);
        AuditNotificationService::notify(
            $request->user(),
            'Pengaturan Sistem',
            'Update Settings NMS',
            'System Settings',
            'Parameter diubah: ' . implode(', ', $changedKeys),
            '⚙️'
        );

        return response()->json(['message' => 'Settings updated successfully']);
    }
}
