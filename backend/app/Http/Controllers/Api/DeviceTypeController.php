<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\DeviceType;
use App\Services\AuditNotificationService;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;

class DeviceTypeController extends Controller
{
    public function index(): JsonResponse
    {
        $types = DeviceType::all();
        return response()->json($types);
    }

    use \App\Traits\ProcessesIconUploads;

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'name'      => ['required', 'string', 'max:50', 'unique:device_types,name'],
            'label'     => ['required', 'string', 'max:100'],
            'icon_svg'  => ['nullable', 'string'],
        ]);

        if ($request->hasFile('icon_file')) {
            $data['icon_svg'] = $this->processIconUpload($request->file('icon_file'));
        }

        $data['is_custom'] = true;

        $type = DeviceType::create($data);

        AuditNotificationService::notify(
            $request->user(),
            'Pengaturan Sistem',
            'Tambah Tipe Perangkat',
            "{$type->label} ({$type->name})",
            'Tipe perangkat baru ditambahkan.',
            '🏷️'
        );

        return response()->json($type, 201);
    }

    public function update(Request $request, DeviceType $deviceType): JsonResponse
    {
        $data = $request->validate([
            'label'     => ['required', 'string', 'max:100'],
            'icon_svg'  => ['nullable', 'string'],
        ]);

        if ($request->hasFile('icon_file')) {
            $data['icon_svg'] = $this->processIconUpload($request->file('icon_file'));
        }

        $deviceType->update($data);

        AuditNotificationService::notify(
            $request->user(),
            'Pengaturan Sistem',
            'Edit Tipe Perangkat',
            "{$deviceType->label} ({$deviceType->name})",
            'Detail tipe perangkat diperbarui.',
            '✏️'
        );

        return response()->json($deviceType);
    }

    public function destroy(Request $request, DeviceType $deviceType): JsonResponse
    {
        if (!$deviceType->is_custom) {
            return response()->json(['error' => 'Cannot delete system default types.'], 403);
        }

        // Optional: Check if devices are using this type
        $inUse = \App\Models\Device::where('type', $deviceType->name)->exists();
        if ($inUse) {
            return response()->json(['error' => 'Cannot delete type that is currently in use by devices.'], 409);
        }

        $label = "{$deviceType->label} ({$deviceType->name})";
        $deviceType->delete();

        AuditNotificationService::notify(
            $request->user(),
            'Pengaturan Sistem',
            'Hapus Tipe Perangkat',
            $label,
            'Tipe perangkat dihapus.',
            '🗑️'
        );

        return response()->json(['message' => 'Device type deleted.']);
    }
}
