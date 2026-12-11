'use client';

import React, { useState } from 'react';
import { User, Key, Trash2, AlertTriangle, Mail } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/hooks/useAuth';
import { createLogger } from '@/lib/logger';
import { passwordError } from '@/lib/passwordPolicy';
import { ChangeEmailDialog } from './ChangeEmailDialog';
import { inputClasses } from '@/components/ui/inputClasses';

const log = createLogger('components/settings/AccountSettings');

interface AccountSettingsProps {
  isLoading: boolean;
  onNotification: (notification: { type: 'success' | 'error', message: string }) => void;
}

export function AccountSettings({ onNotification }: AccountSettingsProps) {
  const { user, isGuest } = useAuth();
  const [showPasswordDialog, setShowPasswordDialog] = useState(false);
  const [showEmailDialog, setShowEmailDialog] = useState(false);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [saving, setSaving] = useState(false);

  // Password change state
  const [passwordData, setPasswordData] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [passwordErrors, setPasswordErrors] = useState<Record<string, string>>({});

  // Delete account state
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const closeDeleteDialog = () => {
    setShowDeleteDialog(false);
    setDeleteConfirmText('');
    setDeletePassword('');
  };

  // Password change handler
  const handlePasswordChange = async () => {
    // Validate password
    const errors: Record<string, string> = {};

    if (!passwordData.currentPassword) {
      errors.currentPassword = 'Current password is required';
    }

    const newPasswordError = passwordData.newPassword
      ? passwordError(passwordData.newPassword)
      : 'New password is required';
    if (newPasswordError) {
      errors.newPassword = newPasswordError;
    }

    if (!passwordData.confirmPassword) {
      errors.confirmPassword = 'Please confirm your new password';
    } else if (passwordData.newPassword !== passwordData.confirmPassword) {
      errors.confirmPassword = 'Passwords do not match';
    }

    setPasswordErrors(errors);

    if (Object.keys(errors).length > 0) return;

    try {
      setSaving(true);

      const response = await fetch('/api/users/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({
          currentPassword: passwordData.currentPassword,
          newPassword: passwordData.newPassword,
        }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Failed to change password');
      }

      setShowPasswordDialog(false);
      setPasswordData({ currentPassword: '', newPassword: '', confirmPassword: '' });
      onNotification({ type: 'success', message: 'Password changed successfully!' });
    } catch (error) {
      log.error('Error changing password', { err: error });
      onNotification({
        type: 'error',
        message: error instanceof Error ? error.message : 'Failed to change password'
      });
    } finally {
      setSaving(false);
    }
  };

  // Delete account handler
  const handleDeleteAccount = async () => {
    if (deleteConfirmText !== 'DELETE' || !deletePassword) {
      onNotification({ type: 'error', message: 'Enter your password and type DELETE to confirm' });
      return;
    }

    try {
      setSaving(true);

      const response = await fetch('/api/users/delete-account', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({ password: deletePassword, confirmText: deleteConfirmText }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Failed to delete account');
      }

      // Redirect to home page after successful deletion
      window.location.href = '/';
    } catch (error) {
      log.error('Error deleting account', { err: error });
      onNotification({
        type: 'error',
        message: error instanceof Error ? error.message : 'Failed to delete account'
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* User Information */}
      <Card className="p-6">
        <div className="flex items-center space-x-3 mb-6">
          <User size={36} className="text-accent-primary" />
          <h2 className="text-2xl font-bold text-fg">Account Information</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <label className="block text-sm font-medium text-fg mb-2">
              Email Address
            </label>
            <input
              type="email"
              value={user?.email || ''}
              className={inputClasses()}
              readOnly
            />
            {pendingEmail ? (
              <p className="text-xs text-fg-muted mt-1" role="status">
                Confirmation sent to <span className="font-medium">{pendingEmail}</span>. Open the link to finish.
              </p>
            ) : (
              <p className="text-xs text-fg-muted mt-1">
                {user?.email && !user.is_verified ? 'Not verified yet' : 'Email changes require confirmation'}
              </p>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-fg mb-2">
              Username
            </label>
            <input
              type="text"
              value={user?.username || ''}
              className={inputClasses()}
              readOnly
            />
            <p className="text-xs text-fg-muted mt-1">
              Username changes coming soon
            </p>
          </div>
        </div>

        {!isGuest && (
          <div className="mt-6 pt-6 border-t border-border-subtle">
            <div className="flex justify-between items-center">
              <div>
                <h3 className="font-medium text-fg">Email</h3>
                <p className="text-sm text-fg-muted">Move your account to a different email address</p>
              </div>
              <Button variant="secondary" onClick={() => setShowEmailDialog(true)}>
                <Mail size={16} className="mr-2" />
                Change Email
              </Button>
            </div>
          </div>
        )}

        <div className="mt-6 pt-6 border-t border-border-subtle">
          <div className="flex justify-between items-center">
            <div>
              <h3 className="font-medium text-fg">Password</h3>
              <p className="text-sm text-fg-muted">Change your account password</p>
            </div>
            <Button variant="secondary" onClick={() => setShowPasswordDialog(true)}>
              <Key size={16} className="mr-2" />
              Change Password
            </Button>
          </div>
        </div>
      </Card>

      {/* Danger Zone (guests have no password to confirm with) */}
      {!isGuest && (
      <Card className="p-6 border-accent-danger">
        <div className="flex items-center space-x-3 mb-6">
          <AlertTriangle size={24} className="text-accent-danger" />
          <h2 className="text-2xl font-bold text-accent-danger">Danger Zone</h2>
        </div>

        <div className="flex justify-between items-center">
          <div>
            <h3 className="font-medium text-fg">Delete Account</h3>
            <p className="text-sm text-fg-muted">
              Permanently delete your account and all data. This action cannot be undone.
            </p>
          </div>
          <Button variant="danger" onClick={() => setShowDeleteDialog(true)}>
            <Trash2 size={16} className="mr-2" />
            Delete Account
          </Button>
        </div>
      </Card>
      )}

      <ChangeEmailDialog
        isOpen={showEmailDialog}
        currentEmail={user?.email ?? null}
        onClose={() => setShowEmailDialog(false)}
        onRequested={(email) => {
          setPendingEmail(email);
          onNotification({ type: 'success', message: `Confirmation link sent to ${email}.` });
        }}
      />

      {/* Password Change Modal */}
      {showPasswordDialog && (
        <Modal isOpen={showPasswordDialog} onClose={() => setShowPasswordDialog(false)} title="Change Password">
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-fg mb-2">
                Current Password
              </label>
              <input
                type="password"
                value={passwordData.currentPassword}
                onChange={(e) => setPasswordData(prev => ({ ...prev, currentPassword: e.target.value }))}
                className={inputClasses(!!passwordErrors.currentPassword)}
              />
              {passwordErrors.currentPassword && (
                <p className="text-sm text-accent-danger mt-1">{passwordErrors.currentPassword}</p>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium text-fg mb-2">
                New Password
              </label>
              <input
                type="password"
                value={passwordData.newPassword}
                onChange={(e) => setPasswordData(prev => ({ ...prev, newPassword: e.target.value }))}
                className={inputClasses(!!passwordErrors.newPassword)}
              />
              {passwordErrors.newPassword && (
                <p className="text-sm text-accent-danger mt-1">{passwordErrors.newPassword}</p>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium text-fg mb-2">
                Confirm New Password
              </label>
              <input
                type="password"
                value={passwordData.confirmPassword}
                onChange={(e) => setPasswordData(prev => ({ ...prev, confirmPassword: e.target.value }))}
                className={inputClasses(!!passwordErrors.confirmPassword)}
              />
              {passwordErrors.confirmPassword && (
                <p className="text-sm text-accent-danger mt-1">{passwordErrors.confirmPassword}</p>
              )}
            </div>

            <div className="flex justify-end space-x-4 mt-6">
              <Button
                variant="secondary"
                onClick={() => {
                  setShowPasswordDialog(false);
                  setPasswordData({ currentPassword: '', newPassword: '', confirmPassword: '' });
                  setPasswordErrors({});
                }}
              >
                Cancel
              </Button>
              <Button onClick={handlePasswordChange} disabled={saving}>
                {saving ? 'Changing...' : 'Change Password'}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Delete Account Modal */}
      {showDeleteDialog && (
        <Modal isOpen={showDeleteDialog} onClose={closeDeleteDialog} title="Delete Account">
          <div className="space-y-4">
            <div className="flex items-center space-x-3 text-accent-danger mb-4">
              <AlertTriangle size={24} />
              <h3 className="font-bold text-lg">Are you absolutely sure?</h3>
            </div>

            <p className="text-fg">
              This action <strong>cannot be undone</strong>. Deleting your account:
            </p>

            <ul className="list-disc list-inside text-fg-secondary space-y-1">
              <li>Removes your email, password, profile and ratings</li>
              <li>Removes your friends, challenges and chat messages</li>
              <li>Resigns any game you are still playing</li>
              <li>Keeps games you played in your opponents&apos; history, shown as &ldquo;Deleted player&rdquo;</li>
              <li>Frees your username for someone else</li>
            </ul>

            <div className="border-t border-border-subtle pt-4 mt-6 space-y-4">
              <div>
                <label htmlFor="delete-password" className="block text-sm font-medium text-fg mb-2">
                  Your password
                </label>
                <input
                  id="delete-password"
                  type="password"
                  autoComplete="current-password"
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  className={inputClasses()}
                />
              </div>
              <p className="text-sm text-fg-secondary">
                Please type <strong>DELETE</strong> to confirm:
              </p>
              <input
                aria-label="Type DELETE to confirm"
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="Type DELETE to confirm"
                className={inputClasses(true)}
              />
            </div>

            <div className="flex justify-end space-x-4 mt-6">
              <Button variant="secondary" onClick={closeDeleteDialog}>
                Cancel
              </Button>
              <Button
                variant="danger"
                onClick={handleDeleteAccount}
                disabled={saving || deleteConfirmText !== 'DELETE' || !deletePassword}
              >
                {saving ? 'Deleting...' : 'Delete Account'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
