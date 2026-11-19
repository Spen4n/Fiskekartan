# Database error codes for the web client

RPCs raise errors with a SQLSTATE and a short message. The client maps them to user-facing English text and never shows raw database messages.

## Stable business codes (Requirement 2.13, design X11)

| SQLSTATE | Message | Raised by | Meaning |
|---|---|---|---|
| FK001 | `quota_exceeded` | `create_pin`, `set_pin_visibility`, `favorite_pin` | Rolling-window limit reached (publish 10/24 h and 40/7 days; private pins 30/24 h; copies 30/24 h) |
| FK002 | `not_owner` | pin RPCs, `toggle_own_favorite`, `set_pin_species` | Caller does not own the pin, or the pin is a copy where a normal pin is required |
| FK003 | `restricted_area` | trigger on `pins` | Public pin inside a restricted area |
| FK004 | `image_unavailable` | slot rules | Image is not active |
| FK005 | `image_limit_reached` | upload (step E) | All seven slots used |
| FK006 | `own_pin_use_toggle` | `favorite_pin` | Own pins are marked with `toggle_own_favorite`, not copied |
| FK007 | `reauthentication_required` | account deletion (step F) | No recent password verification |
| FK008 | `processing_in_progress` | image processing (step E) | A valid processing lease exists |
| FK009 | `batch_group_finalized` | bulk privatisation (step F) | Batch after finalisation |
| FK010 | `invalid_ticket` | guest reports (step F) | Missing, used or expired ticket, or failed Turnstile |
| FK011 | `username_taken` | sign-up, `change_username` | Username taken, ignoring case |
| FK012 | `username_change_too_soon` | `change_username` | Less than 30 days since the last change |
| FK013 | `invalid_username` | sign-up, `change_username` | Not 3 to 20 characters from `A-Z a-z 0-9 _` |
| FK014 | `image_too_large` | `process-upload` (HTTP 422) | Longest side above 2048 px; the image is failed, the user must pick another photo |
| FK015 | `image_invalid` | `process-upload` (HTTP 422) | Not JPEG/PNG/WebP, corrupt or truncated; the image is failed |
| FK000 | `unknown error code` | internal | Programming error; show a generic message |

## Supplementary codes (technical, accepted in the step D review)

These are not business codes, but the client should handle them.

| SQLSTATE | Message | Raised by | Client handling |
|---|---|---|---|
| 28000 | `not_authenticated` | every user RPC | Not signed in or email not confirmed: show the sign-in or verification notice |
| 42501 | `permission_denied` or a privilege error | admin RPCs, direct table writes | Generic "not allowed" |
| P0002 | `pin_not_found` | `favorite_pin` | Pin is private, deleted, a copy or does not exist (one message on purpose, so a private pin's existence is not revealed) |
| P0002 | `image_not_found` | `remove_image_from_pin` | The caller owns the pin but the image has no slot on it |
| 23505 | `already_favorited` | `favorite_pin` | The user already has a copy of this pin |
| 22023 | `too_many_species` | `create_pin`, `set_pin_species` | More than 15 species |
| 22023 | `duplicate_species`, `unknown_species` | `create_pin`, `set_pin_species` | Same species twice, or not an approved species |
| 22023 | `invalid_visibility` | `create_pin`, `set_pin_visibility` | Visibility other than `private` or `public` |
| 22023 | `invalid_content_type` | `request_upload` | Not image/jpeg, image/png, image/webp or image/heic |
| 22023 | `invalid_byte_size` | `request_upload` | Size not between 1 byte and 10 MB (10485760) |
| 22023 | `too_many_ids` | `get_pin_owner_info` | More than 50 pin ids in one call |
| none (HTTP 503) | `processing_failed_transient` | `process-upload` | Transient server problem; the lease was released. The client retries once automatically (D-40) |
| none (HTTP 409) | `processing_in_progress` | `process-upload` | Another attempt holds the lease. Body has `retry_after_seconds` (1 to 180) |
| none (HTTP 410) | `image_removed` | `process-upload` | The slot was removed or the image failed meanwhile. Permanent |
| none (HTTP 404) | `image_not_found` | `process-upload` | Unknown image id. Permanent |
| none (HTTP 404) | `upload_missing` | `process-upload` | The raw file is not in Storage (not uploaded yet). The lease is released; permanent for the client call, the user may upload again |
| none (HTTP 422) | `processing_failed` | `process-upload` | The image was already failed by an earlier attempt. Permanent |
| none (HTTP 400/401/403/405) | `invalid_request`, `not_authenticated`, `not_owner`, `method_not_allowed` | `process-upload`, `request-upload` | Bad body, missing or invalid JWT, caller is not the uploader, wrong HTTP method |
| none (HTTP 500/503) | `request_failed` | `request-upload` | Unexpected failure; raw database messages are never returned |
| 23514 | check violation | direct writes, `create_pin` | Field validation (name 1 to 80, permit info 500, description 2000, coordinates, permit status, design JSON); validate in the form first |