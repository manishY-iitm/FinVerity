"""Human-reviewed follow-up draft generator (never sends emails or WhatsApp messages automatically)."""

from __future__ import annotations

from dataclasses import dataclass

from ...llm_service import generate_followup
from ...models import FollowupRequest


@dataclass(frozen=True)
class DraftResult:
    subject: str
    whatsapp_text: str
    email_text: str
    wa_link: str
    requires_human_approval: bool = True
    auto_sent: bool = False


def generate_review_draft(request: FollowupRequest) -> DraftResult:
    """Generate buyer-facing WhatsApp & email drafts strictly for human review."""
    response = generate_followup(request)
    return DraftResult(
        subject=response.subject,
        whatsapp_text=response.whatsapp_text,
        email_text=response.email_text,
        wa_link=response.wa_link,
        requires_human_approval=True,
        auto_sent=False,
    )
