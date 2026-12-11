'use client';

import React, { useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { inputClasses } from '@/components/ui/inputClasses';

export interface ChangeEmailDialogProps {
  isOpen: boolean;
  currentEmail: string | null;
  onClose: () => void;
  /** Called with the address the confirmation link was sent to. */
  onRequested: (pendingEmail: string) => void;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ChangeEmailDialog({ isOpen, currentEmail, onClose, onRequested }: ChangeEmailDialogProps) {
  const [newEmail, setNewEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const close = () => {
    setNewEmail('');
    setCurrentPassword('');
    setError(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = newEmail.trim();
    if (!EMAIL_PATTERN.test(email)) return setError('Enter a valid email address');
    if (currentEmail && email.toLowerCase() === currentEmail.toLowerCase()) {
      return setError('That is already your email address');
    }
    if (!currentPassword) return setError('Current password is required');

    setSaving(true);
    setError(null);
    try {
      const response = await fetch('/api/users/change-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ newEmail: email, currentPassword }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.success) {
        setError(body.error || 'Failed to change email');
        return;
      }
      onRequested(body.data?.pendingEmail ?? email);
      close();
    } catch {
      setError('Failed to change email');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={close} title="Change Email">
      <form className="space-y-4" onSubmit={handleSubmit} noValidate>
        <p className="text-sm text-fg-secondary">
          We&apos;ll send a confirmation link to the new address. Your email stays the same until you open it.
        </p>
        <div>
          <label htmlFor="change-email-new" className="block text-sm font-medium text-fg mb-2">
            New Email
          </label>
          <input
            id="change-email-new"
            type="email"
            autoComplete="email"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            className={inputClasses()}
          />
        </div>
        <div>
          <label htmlFor="change-email-password" className="block text-sm font-medium text-fg mb-2">
            Current Password
          </label>
          <input
            id="change-email-password"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className={inputClasses()}
          />
        </div>
        {error && (
          <p className="text-sm text-accent-danger" role="alert">
            {error}
          </p>
        )}
        <div className="flex justify-end space-x-4 mt-6">
          <Button type="button" variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Sending...' : 'Send Confirmation'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
