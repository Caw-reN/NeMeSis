<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class CheckPermission
{
    /**
     * Allow access if user holds ANY of the pipe- or comma-separated permissions.
     * Example: middleware('permission:settings.manage|users.manage')
     */
    public function handle(Request $request, Closure $next, string ...$permissions): Response
    {
        $user = $request->user();

        if (!$user) {
            return response()->json(['message' => 'Unauthenticated.'], 401);
        }

        if (!$user->is_active) {
            return response()->json([
                'message' => 'Akun Anda sedang dinonaktifkan oleh Administrator.',
            ], 403);
        }

        $required = [];
        foreach ($permissions as $arg) {
            foreach (preg_split('/[|,]/', $arg) as $p) {
                $p = trim($p);
                if ($p !== '') {
                    $required[] = $p;
                }
            }
        }

        if (empty($required) || $user->hasAnyPermission($required)) {
            return $next($request);
        }

        return response()->json([
            'message'  => 'Anda tidak memiliki izin untuk melakukan tindakan ini.',
            'error'    => 'forbidden',
            'required' => $required,
        ], 403);
    }
}

