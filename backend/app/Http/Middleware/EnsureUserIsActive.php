<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureUserIsActive
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();

        if ($user && !$user->is_active) {
            $user->currentAccessToken()?->delete();

            return response()->json([
                'message' => 'Akun Anda sedang dinonaktifkan oleh Administrator.',
                'error'   => 'account_disabled',
            ], 401);
        }

        return $next($request);
    }
}

