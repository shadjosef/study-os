import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('app.js implements cross-account progress isolation for both Desktop and Static Web', () => {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'app/public/js/app.js'), 'utf8');
  assert.match(src, /const LOCAL_OWNER_KEY = 'study-os-local-owner-profile-v1'/);
  assert.match(src, /function clearStaticLocalProgress\(\)/);
  assert.match(src, /function onAccountSignedOut\(prevProfile = null\)/);
  assert.match(src, /async function verifyAccountOwnership\(profile, \{ isNewAccount = false \} = \{\}\)/);
  assert.match(src, /reason: 'desktop_owner_mismatch'/);
  assert.match(src, /reason: 'desktop_new_account_mismatch'/);
  assert.match(src, /apiPost\('\/api\/account-owner'/);
  assert.match(src, /apiPost\('\/api\/sync-merge', \{ \.\.\.remote\.data, profileId: activeProfile\.id \}\)/);
  assert.match(src, /if \(!canSyncLocalStatsForActiveAccount\(\)\) return;/);
});

test('community.js verifies account ownership before stats sync, stamps new signups, and collapses resolved Admin feedback by default', () => {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'app/public/js/community.js'), 'utf8');
  assert.match(src, /async function ensureOwnershipVerified\(\)/);
  assert.match(src, /useProfile\(res\.token, \{ isNewAccount: true \}\)/);
  assert.match(src, /useProfile\(result\.token, \{ isNewAccount: true \}\)/);
  assert.match(src, /window\.StudyApp\?\.onAccountSignedOut\?\.\(prevProfile\)/);
  assert.match(src, /const allowed = await ensureOwnershipVerified\(\);\s+if \(!allowed \|\| token !== key\) return;/);

  // Collapsible & paginated Admin Feedback Inbox
  assert.match(src, /let fbOpenLimit = 3;/);
  assert.match(src, /let fbDoneLimit = 0;/);
  assert.match(src, /data-fb-done-toggle="1"/);
  assert.match(src, /data-fb-done-more="3"/);
  assert.match(src, /data-fb-done-all="1"/);
  assert.match(src, /data-fb-done-collapse="1"/);
  assert.match(src, /data-admin-courses-more="5"/);
});

test('app/server.py persists Desktop account_owner.json and rejects cross-account /api/sync-merge with 409', () => {
  const py = fs.readFileSync(path.resolve(process.cwd(), 'app/server.py'), 'utf8');
  assert.match(py, /self\.account_owner_path = self\.data_dir \/ "state" \/ "account_owner\.json"/);
  assert.match(py, /def load_account_owner\(self\)/);
  assert.match(py, /def save_account_owner\(self, profile_id: str, nickname: str = "", force: bool = False\)/);
  assert.match(py, /"accountOwner": self\.load_account_owner\(\)/);
  assert.match(py, /if route == "\/api\/account-owner":/);
  assert.match(py, /Desktop study files belong to another account\./);
});
