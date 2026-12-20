# DNS records for sending mail as takekash.com (replace 203.0.113.10 with the mail server's fixed IP)

Mail only reaches Gmail, Yahoo and Microsoft inboxes when all of these pass. Add them where takekash.com's DNS lives.

| Type | Name | Value |
|---|---|---|
| A | mail.takekash.com | 203.0.113.10 |
| MX | takekash.com | mail.takekash.com (priority 10) only if this server also receives mail |
| TXT | takekash.com | v=spf1 ip4:203.0.113.10 ~all (merge with any existing SPF, one record only) |
| TXT | (the DKIM name Postal shows for the domain) | (the DKIM value Postal shows) |
| TXT | _dmarc.takekash.com | v=DMARC1; p=none; rua=mailto:dmarc@takekash.com (move to p=quarantine after a clean month) |

Also required: reverse DNS (PTR) for 203.0.113.10 pointing to mail.takekash.com, set at the server provider.
Warm-up: week 1 send at most 50 a day to people who asked for mail, then double every few days. Never send to a bought list.
Then on the site: MAIL_PROVIDER=relay, MAIL_RELAY_URL (Postal's send endpoint), MAIL_RELAY_TOKEN. lib/mail.cjs already uses them.
