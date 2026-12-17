import { useState } from 'react';
import { Input } from '../ui';
import './backup-tab.css';

/** The password-entry body for the backup/restore confirm() dialogs in CrmAdminPanel. */
export default function BackupPassphrasePrompt({ isAr, hint, onChange }) {
  const [value, setValue] = useState('');
  return (
    <div className="backup-passphrase">
      <Input
        label={isAr ? 'كلمة السر' : 'Passphrase'}
        type="password"
        autoComplete="new-password"
        value={value}
        onChange={(e) => { setValue(e.target.value); onChange(e.target.value); }}
        placeholder={isAr ? '8 حروف على الأقل' : 'At least 8 characters'}
      />
      {hint && <p className="backup-passphrase__hint">{hint}</p>}
    </div>
  );
}
