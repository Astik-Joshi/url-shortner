import { NextRequest, NextResponse } from 'next/server';

const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:3000';

export async function GET(
  request: NextRequest,
  { params }: { params: { shortCode: string } }
) {
  const { shortCode } = params;

  // Ignore static file probes like favicon.ico or robots.txt
  if (!shortCode || shortCode.includes('.')) {
    return NextResponse.json(
      { success: false, error: 'Not found', statusCode: 404 },
      { status: 404 }
    );
  }

  try {
    const backendRes = await fetch(
      `${BACKEND_URL}/${encodeURIComponent(shortCode)}`,
      {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'user-agent': request.headers.get('user-agent') || '',
          referer: request.headers.get('referer') || '',
        },
        cache: 'no-store',
      }
    );

    const location = backendRes.headers.get('location');
    if (location && backendRes.status >= 300 && backendRes.status < 400) {
      return NextResponse.redirect(location, { status: backendRes.status });
    }

    const body = await backendRes.text();
    return new NextResponse(body, {
      status: backendRes.status,
      headers: {
        'content-type':
          backendRes.headers.get('content-type') || 'application/json',
      },
    });
  } catch {
    return NextResponse.json(
      { success: false, error: 'Backend service unavailable', statusCode: 502 },
      { status: 502 }
    );
  }
}
