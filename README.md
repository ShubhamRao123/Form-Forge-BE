# Form-Forge-BE

## Workspace APIs

Send the JWT returned by a successful signup or sign-in endpoint in every protected request:

```http
Authorization: Bearer <token>
```

## Authentication

The existing password endpoints remain available:

- `POST /api/user/signup` with `{ "name": "...", "email": "...", "phone": "...", "password": "..." }`.
- `POST /api/user/signin` with `{ "email": "...", "password": "..." }`.
- `POST /api/user/otp/request` with `{ "email": "..." }` — sends a six-digit code to a registered email. Codes expire after 10 minutes, can be requested once per minute per email, and allow at most five verification attempts.
- `POST /api/user/otp/verify` with `{ "email": "...", "otp": "123456" }` — consumes the code and returns the same JWT response shape as password sign-in.
- `POST /api/user/google` with `{ "credential": "<Google ID token>" }` — verifies the token against `GOOGLE_CLIENT_ID`, then signs in an existing account or creates one. Google accounts are linked by verified email.

OTP request responses do not reveal whether an email is registered. OTP request and verification endpoints, as well as Google sign-in, are rate-limited through Redis.

Configure these environment variables:

- `JWT_SECRET` — required for signing session tokens; use a long, random secret.
- `BREVO_API_KEY` and `BREVO_SENDER_EMAIL` — required for OTP email delivery. `BREVO_SENDER_NAME` is optional (defaults to `FormForge`).
- `OTP_SECRET` — optional dedicated key for hashing OTP challenges; defaults to `JWT_SECRET`.
- `GOOGLE_CLIENT_ID` — the OAuth client ID used by the frontend to obtain Google ID tokens.

### Folders and forms

- `POST /api/forms/folders` — create a folder with `{ "name": "Feedback", "description": "..." }`.
- `GET /api/forms/folders?limit=50&skip=0` — list the signed-in user's folders.
- `GET /api/forms/folders/:folderId` — retrieve one owned folder.
- `POST /api/forms` — create a form outside a folder.
- `GET /api/forms?limit=50&skip=0` — list forms outside folders.
- `POST /api/forms/folders/:folderId/forms` — create a form in an owned folder.
- `GET /api/forms/folders/:folderId/forms?limit=50&skip=0` — list forms in that folder.
- `GET /api/forms/:formID` — retrieve an owned form.
- `GET /api/forms/all` — list forms across folders for the workspace response index.
- `POST /api/forms/:formID/publish` — publish an owned form and return its persisted `shareToken`.
- `GET /api/forms/public/:shareToken` — read a published form without authentication.
- `POST /api/forms/public/:shareToken/submissions` — submit responses without authentication. Image upload values are image data URLs and are limited to 5 MB per file.
- `GET /api/forms/:formID/submissions` — list all responses for an owned form.
- `GET /api/user/profile` — retrieve the signed-in user's profile.
- `PATCH /api/user/profile/language` with `{ "language": "hi" }` — persist the user's display language (`en`, `hi`, `kn`, `ta`, `ml`, `te`, `bn`, `mr`, or `gu`).

Form creation accepts `name`, optional `description`, `settings`, and `status`, plus an `inputs` array (or `elements` for compatibility):

```json
{
  "name": "Customer feedback",
  "description": "Tell us about your experience",
  "inputs": [
    { "type": "BubbleText", "content": "Your feedback matters" },
    { "type": "TextInput", "label": "Name", "placeholder": "Your name", "required": true },
    { "type": "TextInput", "label": "Email", "inputType": "email", "required": true },
    { "type": "Textarea", "label": "Comments", "helpText": "Share any details" },
    { "type": "Select", "label": "Rating", "options": ["Excellent", "Good", "Needs improvement"] },
    { "type": "BubbleImage", "imageUrl": "https://example.com/banner.png", "altText": "Feedback banner" }
  ],
  "settings": {
    "submitButtonText": "Send feedback",
    "successMessage": "Thanks for your feedback!",
    "allowMultipleSubmissions": true,
    "collectEmail": false
  },
  "status": "draft"
}
```

### Collaboration

- `POST /api/collaboration/requests` with `{ "email": "teammate@example.com" }` — send a request.
- `GET /api/collaboration/requests/pending` — list incoming pending requests after sign-in.
- `GET /api/collaboration/requests/sent` — list requests you sent.
- `PATCH /api/collaboration/requests/:requestId/respond` with `{ "status": "accepted" }` or `{ "status": "declined" }`.
- `GET /api/collaboration/connections` — list accepted connections.

List endpoints accept `limit` (maximum 100) and `skip` pagination parameters. Folder and form data is scoped to the signed-in owner. Redis caches authenticated GET responses per user and invalidates the relevant cache namespace when writes occur.

Published forms use a random share token stored on the form document. Responses are saved in the `FormSubmission` collection; uploaded JPEG, PNG, GIF, and WebP files (up to 5 MB) are stored as data URLs in their answer values.