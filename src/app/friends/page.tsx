'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Users } from 'lucide-react';
import { Header } from '@/components/layout/Header';
import { Footer } from '@/components/layout/Footer';
import { Card } from '@/components/ui/Card';
import { LoadingSpinner } from '@/components/ui/Loading';
import { FriendsPanel } from '@/components/friends/FriendsPanel';
import { useAuth } from '@/hooks/useAuth';
import { useFriends } from '@/hooks/useFriends';

export default function FriendsPage() {
  const router = useRouter();
  const { isAuthenticated, isLoading, isGuest } = useAuth();
  const api = useFriends({ enabled: isAuthenticated && !isGuest });

  useEffect(() => {
    if (!isLoading && !isAuthenticated) router.push('/login');
  }, [isAuthenticated, isLoading, router]);

  let body: React.ReactNode;
  if (isLoading || !isAuthenticated) {
    body = (
      <div className="flex justify-center py-24">
        <LoadingSpinner size="lg" />
      </div>
    );
  } else if (isGuest) {
    body = (
      <Card className="p-8 text-center">
        <p className="text-fg-secondary">Create an account to add friends and see when they&apos;re online.</p>
      </Card>
    );
  } else {
    body = <FriendsPanel api={api} onGameStart={(gameId) => router.push(`/game/${gameId}`)} />;
  }

  return (
    <>
      <Header />
      <main className="flex-1 min-h-screen bg-surface-base">
        <div className="container mx-auto px-4 py-8 max-w-2xl">
          <h1 className="text-3xl font-bold text-fg flex items-center gap-3 mb-6">
            <Users size={32} className="text-accent-primary" />
            Friends
          </h1>
          {body}
        </div>
      </main>
      <Footer />
    </>
  );
}
