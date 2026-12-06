<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Area;
use App\Models\Device;
use App\Services\AuditNotificationService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;

class AreaController extends Controller
{
    public function index()
    {
        return response()->json(Area::withCount('devices')->get());
    }

    public function show(Area $area)
    {
        return response()->json($area->load('devices'));
    }

    public function store(Request $request)
    {
        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'description' => 'nullable|string',
        ]);

        $area = Area::create($validated);

        AuditNotificationService::notify(
            $request->user(),
            'Area Maps',
            'Buat Area Map Baru',
            $area->name,
            $area->description ?: 'Area map baru dibuat.',
            '🗺️'
        );

        return response()->json($area, 201);
    }

    public function update(Request $request, Area $area)
    {
        $validated = $request->validate([
            'name' => 'sometimes|string|max:255',
            'description' => 'nullable|string',
            'canvas_data' => 'nullable|string',
        ]);

        $area->update($validated);

        if ($request->hasAny(['name', 'description'])) {
            AuditNotificationService::notify(
                $request->user(),
                'Area Maps',
                'Edit Area Map',
                $area->name,
                'Detail area map diperbarui.',
                '✏️'
            );
        }

        return response()->json($area);
    }

    public function destroy(Request $request, Area $area)
    {
        $areaName = $area->name;
        if ($area->image_path) {
            Storage::disk('public')->delete($area->image_path);
        }
        $area->delete();

        AuditNotificationService::notify(
            $request->user(),
            'Area Maps',
            'Hapus Area Map',
            $areaName,
            'Area map dihapus dari sistem.',
            '🗑️'
        );

        return response()->json(null, 204);
    }

    public function uploadImage(Request $request, Area $area)
    {
        $request->validate([
            'image' => 'required|image|max:10240', // max 10MB
        ]);

        if ($area->image_path) {
            Storage::disk('public')->delete($area->image_path);
        }

        $path = $request->file('image')->store('areas', 'public');
        $area->update(['image_path' => $path]);

        AuditNotificationService::notify(
            $request->user(),
            'Area Maps',
            'Upload Gambar Peta Area',
            $area->name,
            'Gambar denah area diperbarui.',
            '🖼️'
        );

        return response()->json(['image_path' => $path]);
    }
}
