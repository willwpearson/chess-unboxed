'use client';

import React, { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { Header } from '@/components/layout/Header';
import { Footer } from '@/components/layout/Footer';
import { Card } from '@/components/ui/Card';
import { VerifyEmailStatus } from '@/components/auth/VerifyEmailStatus';
import { useAuth } from '@/hooks/useAuth';

function VerifyEmailContent() {
  const token = useSearchParams().get('token');
  const { verifyEmail } = useAuth();

  if (!token) {
    return (
      <Card className="w-full max-w-md mx-auto p-6">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-fg mb-2">Invalid link</h2>
          <p className="text-sm text-fg-secondary">This verification link is missing or malformed.</p>
        </div>
      </Card>
    );
  }

  return <VerifyEmailStatus token={token} verify={verifyEmail} />;
}

export default function VerifyEmailPage() {
  return (
    <>
      <Header />
      <main className="flex-1 min-h-screen bg-surface-base">
        <div className="container mx-auto px-4 py-12">
          <div className="max-w-md mx-auto">
            <div className="text-center mb-8">
              <h1 className="text-3xl font-bold mb-2 text-accent-primary">Verify Email</h1>
            </div>
            <Suspense fallback={<div className="text-center text-fg-secondary">Loading...</div>}>
              <VerifyEmailContent />
            </Suspense>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
