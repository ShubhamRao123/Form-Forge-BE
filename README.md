# Form-Forge-BE

## Workspace APIs

Send the JWT returned by `POST /api/user/signin` in every protected request:

```http
Authorization: Bearer <token>
```

### Folders and forms

- `POST /api/forms/folders` — create a folder with `{ "name": "Feedback", "description": "..." }`.
- `GET /api/forms/folders?limit=50&skip=0` — list the signed-in user's folders.
- `GET /api/forms/folders/:folderId` — retrieve one owned folder.
- `POST /api/forms/folders/:folderId/forms` — create a form in an owned folder.
- `GET /api/forms/folders/:folderId/forms?limit=50&skip=0` — list forms in that folder.
- `GET /api/forms/:formID` — retrieve an owned form.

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