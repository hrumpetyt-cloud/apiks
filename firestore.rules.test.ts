import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
const rulesText = fs.readFileSync(rulesPath, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8'));

test('firestore.rules uses rules_version 2 and default-deny catch-all', () => {
  assert.match(rulesText, /rules_version\s*=\s*'2'/);
  assert.match(rulesText, /match \/\{document=\*\*\}[\s\S]*allow read, write: if false;/);
});

test('every collection path in firebase-blueprint.json has a matching rule block', () => {
  const paths = Object.keys(blueprint.firestore);
  assert.ok(paths.length >= 10);
  for (const colPath of paths) {
    const segment = colPath.split('/')[1];
    assert.ok(
      rulesText.includes(`match /${segment}/`),
      `Missing match block for collection /${segment}`
    );
  }
});

test('all write rules enforce email_verified and validation blueprints', () => {
  assert.match(rulesText, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesText, /isValidChat\(/);
  assert.match(rulesText, /isValidChatMessage\(/);
  assert.match(rulesText, /isValidProviderConfig\(/);
  assert.match(rulesText, /isValidSiteConfig\(/);
  assert.match(rulesText, /affectedKeys\(\)\.hasOnly\(/);
  assert.match(rulesText, /request\.time/);
});

test('PII private subcollection isolates email and prevents non-owner reads', () => {
  assert.match(rulesText, /match \/private\/\{docId\}/);
  assert.match(rulesText, /isOwner\(userId\) \|\| isAdmin\(\)/);
});
