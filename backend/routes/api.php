<?php

use App\Http\Controllers\Api\AreaController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\DashboardController;
use App\Http\Controllers\Api\DeviceConfigController;
use App\Http\Controllers\Api\DeviceController;
use App\Http\Controllers\Api\DeviceTypeController;
use App\Http\Controllers\Api\MetricsController;
use App\Http\Controllers\Api\QueueModeController;
use App\Http\Controllers\Api\RoleController;
use App\Http\Controllers\Api\TopologyController;
use App\Http\Controllers\Api\UserController;
use App\Http\Controllers\Api\VpsMetricsController;
use App\Http\Controllers\SettingController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| NMS — API Routes
|--------------------------------------------------------------------------
| All routes are prefixed with /api (set in bootstrap/app.php)
| Protected routes require: Authorization: Bearer {sanctum_token}
*/

// =========================================================================
// Authentication (public + self-service)
// =========================================================================
Route::prefix('auth')->group(function () {
    Route::post('login', [AuthController::class, 'login']);

    Route::middleware(['auth:sanctum', 'active'])->group(function () {
        Route::post('logout',          [AuthController::class, 'logout']);
        Route::get('me',               [AuthController::class, 'me']);
        Route::post('change-password', [AuthController::class, 'changePassword']);
    });
});

// Internal background trigger (called by Go worker on scan cycles)
Route::match(['get', 'post'], 'internal/check-queues', [MetricsController::class, 'checkAllQueuesAlerts']);

// =========================================================================
// Protected Routes — require valid Sanctum token + active user
// =========================================================================
Route::middleware(['auth:sanctum', 'active'])->group(function () {

    // ---------------------------------------------------------------------
    // Monitoring & Read-Only Views (monitoring.view)
    // ---------------------------------------------------------------------
    Route::middleware('permission:monitoring.view')->group(function () {
        Route::get('dashboard/summary', [DashboardController::class, 'summary']);

        Route::get('devices',                     [DeviceController::class, 'index']);
        Route::get('devices/{device}',            [DeviceController::class, 'show']);
        Route::get('devices/{device}/logs',       [DeviceController::class, 'logs']);
        Route::get('devices/{device}/interfaces', [DeviceController::class, 'interfaces']);
        Route::get('device_types',                [DeviceTypeController::class, 'index']);

        Route::get('topology',     [TopologyController::class, 'index']);
        Route::get('areas',        [AreaController::class, 'index']);
        Route::get('areas/{area}', [AreaController::class, 'show']);

        // Metrics — Read Mode, Queues & Traffic
        Route::get('devices/{device}/metrics/mikrotik',                 [MetricsController::class, 'mikrotik']);
        Route::get('devices/{device}/metrics/mikrotik/queues',          [MetricsController::class, 'mikrotikQueues']);
        Route::get('devices/{device}/metrics/mikrotik/traffic/live',    [MetricsController::class, 'mikrotikTrafficLive']);
        Route::get('devices/{device}/metrics/mikrotik/traffic/history', [MetricsController::class, 'mikrotikTrafficHistory']);
        Route::match(['get', 'post'], 'devices/queues/check-alerts',    [MetricsController::class, 'checkAllQueuesAlerts']);
        Route::get('devices/{device}/metrics/cisco',                    [MetricsController::class, 'cisco']);
        Route::get('devices/{device}/metrics/vps',                      [VpsMetricsController::class, 'show']);

        // Read queue modes list
        Route::get('queue-modes',        [QueueModeController::class, 'index']);
        Route::get('queue-modes/{mode}', [QueueModeController::class, 'show']);
    });

    // ---------------------------------------------------------------------
    // Device CRUD (devices.manage)
    // ---------------------------------------------------------------------
    Route::middleware('permission:devices.manage')->group(function () {
        Route::delete('devices/bulk',     [DeviceController::class, 'bulkDestroy']);
        Route::post('devices',            [DeviceController::class, 'store']);
        Route::put('devices/{device}',    [DeviceController::class, 'update']);
        Route::patch('devices/{device}',  [DeviceController::class, 'update']);
        Route::delete('devices/{device}', [DeviceController::class, 'destroy']);
    });

    // ---------------------------------------------------------------------
    // Queue Modes — Apply / Switch Mode (queue_modes.apply)
    // ---------------------------------------------------------------------
    Route::middleware('permission:queue_modes.apply')->group(function () {
        Route::get('devices/{device}/queue-modes/{mode}/preview', [QueueModeController::class, 'preview']);
        Route::post('devices/{device}/queue-modes/{mode}/apply',  [QueueModeController::class, 'apply']);
    });

    // ---------------------------------------------------------------------
    // Queue Modes — CRUD & Direct Single Queue Edit (queue_modes.manage)
    // ---------------------------------------------------------------------
    Route::middleware('permission:queue_modes.manage')->group(function () {
        Route::post('queue-modes',                           [QueueModeController::class, 'store']);
        Route::put('queue-modes/{mode}',                     [QueueModeController::class, 'update']);
        Route::delete('queue-modes/{mode}',                  [QueueModeController::class, 'destroy']);
        Route::post('queue-modes/{mode}/duplicate',          [QueueModeController::class, 'duplicate']);
        Route::get('devices/{device}/queue-modes/sync-live', [QueueModeController::class, 'syncLive']);
        Route::post('devices/{device}/queues/update',        [QueueModeController::class, 'updateSingleQueue']);
    });

    // ---------------------------------------------------------------------
    // Device Configuration — Port & VLAN (device_config.manage)
    // ---------------------------------------------------------------------
    Route::middleware('permission:device_config.manage')->group(function () {
        Route::post('/devices/{device}/config/port',        [DeviceConfigController::class, 'togglePort']);
        Route::post('/devices/{device}/config/port-name',   [DeviceConfigController::class, 'renamePort']);
        Route::post('/devices/{device}/config/vlan',        [DeviceConfigController::class, 'changeVlan']);
        Route::post('/devices/{device}/config/port-config', [DeviceConfigController::class, 'updatePortConfig']);
        Route::post('devices/{device}/config/vlan/create',  [DeviceConfigController::class, 'createVlan']);
        Route::post('devices/{device}/config/vlan/delete',  [DeviceConfigController::class, 'deleteVlan']);
    });

    // ---------------------------------------------------------------------
    // Critical Device Actions — Terminal & Reboot (device_config.critical)
    // ---------------------------------------------------------------------
    Route::middleware('permission:device_config.critical')->group(function () {
        Route::post('devices/{device}/config/reboot',  [DeviceConfigController::class, 'reboot']);
        Route::post('devices/{device}/config/execute', [DeviceConfigController::class, 'executeTerminal']);
    });

    // ---------------------------------------------------------------------
    // Topology & Area Maps Editing (topology.manage)
    // ---------------------------------------------------------------------
    Route::middleware('permission:topology.manage')->group(function () {
        Route::post('topology/discover',         [TopologyController::class, 'discover']);
        Route::post('topology/links',            [TopologyController::class, 'storeLink']);
        Route::put('topology/links/{link}',      [TopologyController::class, 'updateLink']);
        Route::delete('topology/links/{link}',   [TopologyController::class, 'destroyLink']);

        Route::post('topology/shapes',           [TopologyController::class, 'storeShape']);
        Route::put('topology/shapes/{shape}',    [TopologyController::class, 'updateShape']);
        Route::delete('topology/shapes/{shape}', [TopologyController::class, 'destroyShape']);
        Route::post('topology/positions',        [TopologyController::class, 'savePositions']);

        Route::post('areas',                     [AreaController::class, 'store']);
        Route::put('areas/{area}',               [AreaController::class, 'update']);
        Route::patch('areas/{area}',             [AreaController::class, 'update']);
        Route::delete('areas/{area}',            [AreaController::class, 'destroy']);
        Route::post('areas/{area}/upload-image', [AreaController::class, 'uploadImage']);
    });

    // ---------------------------------------------------------------------
    // System Settings & Device Types (settings.manage)
    // ---------------------------------------------------------------------
    Route::middleware('permission:settings.manage')->group(function () {
        Route::get('settings',  [SettingController::class, 'index']);
        Route::post('settings', [SettingController::class, 'store']);

        Route::post('device_types',                [DeviceTypeController::class, 'store']);
        Route::put('device_types/{device_type}',   [DeviceTypeController::class, 'update']);
        Route::patch('device_types/{device_type}', [DeviceTypeController::class, 'update']);
        Route::delete('device_types/{device_type}',[DeviceTypeController::class, 'destroy']);
    });

    // ---------------------------------------------------------------------
    // Users & Custom Roles Management (users.manage)
    // ---------------------------------------------------------------------
    Route::middleware('permission:users.manage')->group(function () {
        Route::get('users',                       [UserController::class, 'index']);
        Route::post('users',                      [UserController::class, 'store']);
        Route::put('users/{user}',                [UserController::class, 'update']);
        Route::patch('users/{user}/toggle-active',[UserController::class, 'toggleActive']);
        Route::delete('users/{user}',             [UserController::class, 'destroy']);

        Route::get('permissions',       [RoleController::class, 'permissions']);
        Route::get('roles',             [RoleController::class, 'index']);
        Route::post('roles',            [RoleController::class, 'store']);
        Route::put('roles/{role}',      [RoleController::class, 'update']);
        Route::delete('roles/{role}',   [RoleController::class, 'destroy']);
    });
});
