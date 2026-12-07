# APIK's Firestore Security Specification

## 1. Data Invariants
1. User PII (`email`, budgets) is isolated in `/users/{userId}/private/{docId}` and never readable by non-owners or non-admins.
2. No user can self-elevate to admin via `/users/{userId}` or `/admins/{adminUid}`; only the verified bootstrap admin (`katerinagasina@gmail.com`) or an existing verified admin can manage `/admins/{adminUid}`.
3. A `/chats/{chatId}/messages/{messageId}` document cannot be read, created, updated, or deleted unless the parent `/chats/{chatId}` exists and `ownerId == request.auth.uid` (Master Gate).
4. Provider configurations in `/providers/{providerId}` never store raw API keys (only `secretRef`), and only verified admins can mutate `/providers`, `/roles`, `/siteConfig`, `/translations`, or `/backups`.
5. Every `create` and `update` uses `request.time` for `createdAt`/`updatedAt`, strict `isValidId()`, `hasAll()`/`hasOnly()`, `affectedKeys().hasOnly()`, and immutable ownership fields (`ownerId`, `uid`, `createdAt`).

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Identity Spoofing on Chat Create**: Authenticated User A attempts to create `/chats/chat_1` with `ownerId: "user_B"`.
2. **Self-Admin Elevation**: Authenticated User A attempts to create `/admins/user_A` without being bootstrap admin or existing admin.
3. **Unverified Email Bypass**: Authenticated User with `email: "katerinagasina@gmail.com"` and `email_verified: false` attempts admin write on `/providers/gemini`.
4. **Shadow Field Injection on User Create**: User A creates `/users/user_A` adding ghost field `isAdmin: true`.
5. **PII Cross-Read**: User A attempts `get` on `/users/user_B/private/profile`.
6. **Blanket List Query**: User A attempts unfiltered `list` on `/chats` where documents belong to User B.
7. **Orphaned Message Write**: User A attempts to write `/chats/nonexistent_chat/messages/msg_1`.
8. **Parent-Ownership Violation on Subcollection**: User A attempts to write `/chats/chat_owned_by_B/messages/msg_1`.
9. **Path ID Poisoning**: User A attempts to create `/projects/` with an invalid 200-char or special-character ID `bad/../../id`.
10. **Timestamp Forgery**: User A creates `/projects/proj_1` with backdated client `createdAt` not equal to `request.time`.
11. **Value Poisoning on Update**: User A updates `/chats/chat_1` setting `title` to a 5,000-char string (exceeding `maxLength: 160`) or boolean.
12. **Non-Admin Provider Mutation**: User A attempts to overwrite `/providers/openai` to hijack `endpoint` or `modelId`.
