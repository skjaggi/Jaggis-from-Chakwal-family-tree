# Jaggis of Chakwal Family Tree: Requirements

This is the requirements document for the family tree website at **https://familytree.sjaggi.com**. It describes what the site does today and what is planned next.

**Keeping it current.** Every pull request that adds or changes a feature updates this file *and* the Help page (`site/help.html`) in the same pull request, so both always match what the site does. Add a line to the [Change log](#change-log) at the bottom too.

*History:* the first version of these requirements was written as a Claude Doc on 12 November 2026 ("Jaggi Family Tree App: Requirements"). It was not updated as features shipped, so on 18 November 2026 it was brought up to date and moved here, into the repository, where each pull request can update it. The Claude Doc now points here.

> **Moved (25 Dec 2026).** The family tree now lives in the Family Tree app at **https://app.sjaggi.com/?family=jaggisofchakwal** ("Jaggis of Chakwal"). familytree.sjaggi.com is only a forwarding page (`moved/`, deployed by `.github/workflows/pages.yml`); the old site's code stays in `site/` and comes back by reverting the pull request that made the switch. The old Supabase project is kept read-only for two weeks as a safety net. How the move was done: `docs/JAGGI-MOVE.md` in the family-tree-product repository. This document describes the old site as it was.

---

## 1. Overview

The Jaggis of Chakwal family tree is a phone-friendly website where anyone can look at the family of **Bakhshi Bhanna Mal Jaggi** of pre-Partition Chakwal, Punjab, and invited family members can add and correct people, photos and stories.

**Goals**

- Preserve the family lineage from Bakhshi Bhanna Mal Jaggi in one shared, living record.
- Let relatives fill in their own branches without breaking what is already there.
- Let each contributor control who sees the photos and personal details they add.
- Encourage the family to contribute (Blessings and badges) and collect family history beyond the tree (Library, stories, open questions).
- Later, let any family start and run its own tree on the same platform.

**People**

- **Sunil Kumar Jaggi**: maintains the site and is the main admin ("Creator of the Jaggi Family Tree").
- **Suraj Parkash Jaggi**: admin; had the idea and made the first two family trees the site grew from ("Founder of the Jaggi Family Tree").

## 2. Releases and status

| Release | Target | Status |
|---|---|---|
| 25 Dec 2026 | | **The tree moved into the Family Tree app** (jaggisofchakwal). familytree.sjaggi.com forwards there (old links keep the part after #); no daily rebuild; Help page says so. |
| 10 Dec 2026 | | **From the family product** (Sunil): How are we related?, life timeline, Dates that don't fit, Coming up (birthdays and anniversaries), exact dates beside the years in Edit (birthday, day of death, wedding date), reminder emails (`coming-up` function), two-column Edit form on computers, new-top timing fix. New tables `birthdays`, `death_days`, `anniversaries`, `reminder_emails` (script 2026-12-10-dates-and-reminders.sql). Help sections 4, 5, 9 and 12. |
| Version 1 | Thanksgiving, 26 Nov 2026 | **Live** since 13 Nov 2026, at familytree.sjaggi.com since 14 Nov. Several items first planned for version 2 shipped early: branch admins, custom domain, source and uncertainty fields on screen, edit history. |
| Version 2 | Early 2027 | Planned: linked documents (certificates, letters), GEDCOM import, "How are we related?" between any two people. |
| Future | Later | Open sign-up so any family can start its own tree, self-hosting, App Store and Play Store apps, more languages, prize draws for Blessings. Planned as a separate product: see [PRODUCT-REQUIREMENTS.md](PRODUCT-REQUIREMENTS.md). |

Related project: a printed **coffee table book**, *Jaggis of Chakwal* (about 50 hardcover copies, 12x12 inches or larger, about 100 pages, target first quarter 2027). Its requirements are kept separately (`Jaggis-of-Chakwal-Book-Requirements-and-Samples.pdf` in the project files).

## 3. Users and roles

| Role | Who | Can do |
|---|---|---|
| Visitor | Anyone with the link, no sign-in | See names and relationships, Public details and photos; search; view the tree from any person; Ancestors pages; Help. |
| Member | A relative who was invited and signed in | Everything a visitor can, plus Branch-only details for their branch; the Library and Family Album; claim their own box; suggest additions and edits; add photos; suggest Library links; invite relatives; add open questions; earn Blessings. |
| Branch admin | Any member who has claimed their own box ("This is me") | Changes to their own family go live straight away (see 5.2); approve or decline other members' suggestions for their part of the tree under **Review**. |
| Admin | Family members given the Admin role by a Senior Admin | Edit the whole tree directly with no approval, remove people and links, see and approve or decline everything on **Review** (with Undo), manage members (invite, remove, restore, branch admins, reminder and missing-details emails), give or take back blessings, see visit reports. **Not:** make or remove admins, Book maker, Ask AI, View as a member. |
| Senior Admin | Sunil and Suraj (Sunil, 6 Dec 2026); there can be more | Everything an admin can, plus: **make or remove admins** (role on the Members page, or inviting someone as an admin), the **Book maker**, **Ask AI** and **👁 View as a member**. Kept in its own table (`senior_admins`), not in a member's role, so no admin can give it to themselves. A Senior Admin is still an admin in `profiles.role`. |
| Site owner | Sunil only (one step above Senior Admin) | Everything a Senior Admin can (the owner is always a Senior Admin), plus making or removing **Senior Admins** (Members page) and the **Owner dashboard** link (8.17). Kept in its own table (`site_owners`). |

Only a Senior Admin can change a member's role between Member and Admin on the Members page; only the site owner can make someone a Senior Admin or take it away. A Senior Admin's role can't be lowered until the owner takes Senior Admin away. This is enforced in the database (trigger `guard_admin_roles` on `profiles` and `invites`, function `set_senior_admin`), not only on the screen.

## 4. Sign-in, invitations and claiming your box

### 4.1 Invitations

- The site is invite-only. **Any signed-in member can invite** a relative (Invite page): email, name, and who they are in the tree. Senior Admins can also choose the role (Member or Admin); everyone else, admins included, invites as a member.
- The site emails the invitation (from the family's Gmail sender), with a button that signs them in. WhatsApp and Copy message buttons give a ready-made message to send from the member's own phone.
- The inviter sees the people they invited, with **Resend invitation email**.
- An invitee counts as "signed in" only once they actually sign in (`invites.accepted_at`), not when the invitation is sent.
- No open sign-up.

### 4.2 Signing in

- No passwords. The member types their email and gets an email with a **7-digit code** and a link. Either works; only the newest email works, and each works once.
- The site remembers the member on that device and browser until they sign out.
- A member removed by the admin can no longer sign in (see 9.2).

### 4.3 Claiming your box ("This is me")

- Each member claims the one box in the tree that is them. One account claims one box; each box belongs to one account.
- If the invitation was linked to that box, the claim is instant. Otherwise the inviter or the admin approves it.
- **Claim gate:** right after signing in, an invitee lands on their linked box with a pop-up, "Welcome dear member of Jaggi Family!" / "Is this you?" (once per visit), with a search to pick another box if it isn't them.
- Until they have claimed a box, any add, edit, photo, link or removal first asks them to claim. "My box isn't in the tree yet" lets them continue for that visit so they can add themselves under a parent. Admins and members with a claim waiting for approval are not asked.
- A yellow reminder banner stays at the top until the member has claimed a box.

## 5. Changing the tree

### 5.1 What a member can do

From a person's card (or the pencil on any tree box): **Suggest an edit**, **Add: Child / Spouse / Parent**, **Link to someone already in the tree**, **Add photo** / **Change or center photo** / **Remove photo**.

### 5.2 What goes live and what waits for approval

- **Live straight away (branch admin):** the member, their spouse, their descendants and the descendants' spouses: edit details, add children and spouses, change photos. Also corrections to their own deceased parents and grandparents, unless a sibling or cousin has also claimed a box under them (then those go to the admin).
- **Waits for approval:** everything else, including adding parents, brothers and sisters or cousins, and linking people already in the tree. A suggestion about someone in a branch admin's part of the tree goes to that branch admin's Review; the rest go to the admin.
- **Married-in spouses** can claim their box, edit their own details and look after their children's families, but nobody except the admin can add the parents or siblings of someone who married in (the tree stays about this family).
- **Removals are admin only:** only the admin can remove a person or undo a parent or marriage link, not even as a suggestion. This is enforced in the database.

### 5.3 Approval workflow

1. A member's suggestion is saved as a change request.
2. While it waits, the member sees it on the person's card in a yellow "Waiting for admin approval" box (only they see it) and under **My changes**, where they can withdraw it.
3. The admin or branch admin sees exactly what would change under **Review** and taps Approve or Decline, with an optional note to the member.
4. Approved changes go live. Every change records who made it and when; the card shows "Added and updated by" under Sources.
5. **Recent decisions** has **Undo**: an added person is removed again, edited details go back, a claim is taken back.

### 5.4 Forms

- Save stays pinned at the bottom of the form while scrolling. Closing with ✕ after a change asks "Save your changes?" (Keep editing, Discard changes, Save). Save errors show inside the form.
- **Add spouse: "Also a parent of"** (Sunil, 11 Dec 2026, from the family product): a husband or wife added after the children left 20 children of 10 couples linked to one parent (fixed once by `supabase/updates/2026-12-11-link-second-parents.sql`, run by Sunil 11 Dec 2026: 20 links, same kind as the first link, adopted included). When the person already has children linked to them and to nobody else, the Add spouse form lists them, all ticked; untick a stepchild. After saving, each ticked child is linked to the new husband or wife with the same kind and certainty as their first link (only when the new person is saved straight away). `oneParentChildren()` in site/js/forms.js; test `tests/browser/spouse-children.cjs`.
- **Gender** and **Living?** are required ("Choose..." until picked). Records saved before this rule may still be blank; the Dashboard lists them.
- After saving, a message says how many blessings the change earned or will earn.

## 6. Privacy and visibility

- Names and who is related to whom are public.
- Birth and death years, places, profession, notes and stories, and photos are each marked **Public** (anyone) or **Family branch only** (signed-in members of that branch). The admin sees everything.
- **Default:** new details and photos start as Family branch only for everyone, living or deceased. The person adding them can choose Public. Choosing Public for a living person (or someone not yet marked as passed away) shows a yellow warning that people outside the family will see it.
- **Marriage dates** (start and end dates, and notes about a marriage) are shown to everyone only when both spouses have passed away. Otherwise only the admin and members whose branch includes either spouse see them. Who is married to whom stays public.
- **Adopted, step and foster labels** are hidden from signed-out visitors for living children, who appear as ordinary children of their parents. Signed-in family see the label.
- A member's **branch** is their own line plus their spouse's line, set by who they are in the tree. Branches start at Generation 4 (for example everyone descended from Tapashi Ram Jaggi).
- Branch-only items are enforced by the database (row level security), not just hidden on screen.
- Search engine pages exist only for people marked as passed away, with Public details only (see 8.9). Because details start as Family branch only, an ancestor shows on these pages only with details someone chose to make Public. Living people are never named there.
- **Visits:** signed-in members' page views are recorded and shown only to the admin. Visitors who are not signed in are counted anonymously by GoatCounter (no cookies, no names).

## 7. Data

### 7.1 Person fields

| Field | Required | Notes |
|---|---|---|
| Title | No | For example "Bakhshi" |
| First name(s) | Yes | |
| Last name at birth | No | Maiden name for married women (database column `surname`). Shown on the tree box. |
| Married last name / other names | No | Married name, nicknames, other spellings (column `other_names`). Card shows "Also known as …". |
| Gender | Yes | Male, Female, Other |
| Living? | Yes | Living or Deceased |
| Birth year and place | No | **Years** in the tree; an optional month and day can be added beside them, kept apart and seen by signed-in family only (8.19); approximate allowed ("c. 1925", "1930s"). Place is free text, e.g. "Chakwal, Punjab". |
| Death year and place | No | Same rules |
| Profession | No | Free text |
| Notes / Story | No | Memories and stories ("stories = notes") |
| Sources | No | Where the information came from (e.g. "Dadi's memory", "school records") |
| What's uncertain | No | Anything not confirmed |
| Profile photo | No | One per person; square, centred by the member with drag and zoom, saved as a 640×640 JPEG |
| Visibility | Yes | Public or Family branch only, per person's details and per photo; starts as Family branch only |

### 7.2 Relationships

- Parent and child: Birth, Adopted, Step or Foster; Confirmed or Uncertain. An uncertain parent shows "?" and a dashed line (e.g. Ram Lal and Agya Lal Jaggi, father Gokal Chand **or** Chunni Lal).
- Marriages: any number per person, status married, divorced, widowed or separated, with optional dates.
- Daughters' children appear in the tree under the daughter and her husband.

### 7.3 Database tables (Supabase)

`people`, `person_details`, `parent_child`, `unions` (the tree); `change_requests` (suggestions and history); `invites`, `profiles`, `removed_members` (members); `blessing_adjustments` (manual blessings; points themselves come from the `blessings_ledger` view); `library_links`; `research_questions` (open questions); `not_duplicates`; `page_views` (member visits); `book_drafts` (family books, admins only) and the private storage bucket `book-photos` (photos uploaded for a book); `ai_settings`, `ai_usage` and `ai_findings` (AI helper, admins only); `book_shares` (read-only copies of books shared by link, admins only, opened through `shared_book()`) and the public bucket `book-shared` (their photos).

### 7.4 Seed data

The tree launched with about 70 people transcribed from the two family tree PDFs (`Jaggi_Family_Tree.pdf`, Generations 1 to 5, and `Bakhshi_Hari_Singh_Jaggi_Final_Family_Tree-v2.pdf`, Generations 1 to 6), including the uncertain-parent case, the 1933 Arya High School note and the source "family oral history and pre-Partition Chakwal archives". Members have since added more (about 100 people by 15 Nov 2026).

## 8. Features

### 8.1 Tree view

- One view: a vertical scrolling tree with the root centred at the top. Scroll with mouse wheel, two fingers or drag; pinch or **+ / −** to zoom. One line above the tree holds both where the tree starts and the "you are here" path (the generation and family in the middle of the screen; tap a name to go there). On phones it splits into a few short rows that scroll sideways instead of wrapping.
- **Start tree from** (signed-in members only): a drop-down of everyone who has children, grouped by generation (alphabetical within each; same names in one generation show their parent). Picking someone redraws the tree from them and their descendants (married-in spouses still shown). The line shows their ancestors above as clickable names (to step back up), and a badge such as "Gen 4 · 3 generations above". Remembered per account in that browser (also when set with an ancestor name or **Show tree from here**): the next visit opens from the same person instead of the member's own line. Picking the top ancestor clears it, and the tree opens on the member's own line again. Never saved or used while the admin is using **View as**. Visitors keep "Showing from" with the ancestor path and **Whole tree**.
- Married-in husbands and wives are listed in **Start tree from** too, in their partner's generation, as "Name (with Partner)"; picking one starts the tree from the couple. When both parents of a child are otherwise equal, the child is drawn under the parent with the same last name at birth, then the father (the other shows as married in), whatever order they were added in; and when someone is added above the top of the tree, the tree moves up to them at once (30 Nov 2026, Sunil, from the product's Cooper test).
- **Opens on your own line:** a signed-in member with a claimed box (or, until they claim, the box their invitation is linked to) first sees the tree from the top ancestor with only the path down to their own box open, their box and all their descendants open, and every other branch closed. On wider screens it zooms out to show that line (never below half size); on phones it starts at their box. It applies on the first look at the main tree and again right after signing in or having a claim approved; after that, what they open or close stays as they left it. Visitors and members with no box at all see the first three generations. **View as** opens the viewed member's line the same way.
- **Show tree from here** redraws the tree from any person; the ancestor line at the top leads back up, or **Whole tree**.
- **Children oldest first** (11 Dec 2026, Sunil): brothers and sisters are ordered oldest on the left to youngest on the right (oldest on top when stacked in a column) everywhere (tree, list, person card, book, PDF and GEDCOM export), worked out each time from their birth dates (year, or full date when given; "c. 1890" and "1930s" count). Adding an older child later, or filling in a birth year, re-orders them by itself; nothing is stored. Children with no birth year keep their place in the order they were entered (or imported) in. Visitors who cannot see a birth date see the entered order.
- Compact layout: children without children of their own are stacked in a column; a teal circle under a box shows the number of children and opens or closes that family.
- Married-in spouses have their own smaller box with a dashed edge below their partner, joined by two gold rings.
- Each branch has its own pastel colour (top edge of the box). Long names wrap to two lines.
- Signed-in members get a pencil on each box to open its edit form.
- **Hover balloon:** resting the mouse on a box (or press and hold on a phone) shows a larger photo, years and age, birthplace, work, spouse, children, branch and how the person is related to the viewer.
- Special badges (Founder, Creator) show on those people's boxes.
- **List** view: a simple indented list for small phones.

### 8.2 Search

Search by name, including partial names; spelling variants such as Parkash / Prakash still match. Picking a result goes to that person.

### 8.3 Person card

Photo, all visible details, "Also known as", parents, spouse(s), children and siblings (each tappable), the **🔗 How are we related?** button (8.18), the **Life timeline** (8.18), the **🎂 Birthday** line with Add birthday / Change for signed-in members, and "Died on" when a day of death is known (8.19), Sources with "Added and updated by", pending changes (to their author), **In the Library** links about the person, and the action buttons at the top.

### 8.4 Dashboard

- Numbers: people, generations, marriages, branches, photos, sources.
- **Needs attention:** missing birth year, birthplace, parent, photo, source; **Not known if living** and **Gender not recorded** (names open the edit form directly); **Possible duplicates**: pairs with their parents, same gender and similar spelling only, placeholder names skipped; admin **Not a duplicate** removes a pair. **Only one parent linked, but that parent is married** (11 Dec 2026): each such child with a button **Add <husband or wife> as parent** per partner of that parent (same kind and certainty; links by anyone but the admin go for approval).
- **Coming up** (8.19): birthdays and anniversaries this week (members only) and this year's round-number birthdays, anniversaries and remembrance years.
- **Dates that don't fit** (mistake checker, 8.18): years that cannot all be right, ⚠ almost certainly a mistake or ? worth a check, each with links to the people.
- People per branch, born by period, birthplaces, earliest ancestors, common first names.
- **Open questions:** things the family is still finding out; any signed-in member can add one.
- Admin only: Visits by family members, and the public visitor summary from GoatCounter.

### 8.5 Export

- **Make the PDF:** a family book printed or saved as PDF: cover page with the full Jaggis of Chakwal logo, the tree as an indented chart, and a page per person with years, places and photo. Every page has a small logo header and the copyright footer with the Quantum Nexus mark.
- **.ged** (GEDCOM) file for Ancestry, FamilySearch, MyHeritage and other programs.
- **One person and everyone below them** (Sunil, 11 Dec 2026, from the family product). The GEDCOM card has two choices: **The whole tree** (the default) or **One person and everyone below them** with a **Start from** list of everyone (name, years, "child of …") and a tick box **Also include the parents of husbands and wives**. The file then has that person, all their descendants (every child link, adopted and step included), and the husbands and wives of all of them (also a child's other parent with no marriage recorded); with the tick box, those husbands' and wives' parents too. Everyone else is left out, and links to them are dropped, so the starting person has no parents in the file. A line shows how many people will be in the file. The file is named `<site>-from-<First-Last>-<date>.ged`. Each person card with children has **⬇ Family file from here**, which opens `#/export?from=<id>` with that person picked. Same privacy as the whole-tree file. Code: `peopleFrom()` and `buildGedcom({ fromId, inLaws })` in `site/js/gedcom.js`; test `tests/browser/ged-from.cjs`.
- Both include only what the viewer is allowed to see.

### 8.6 Blessings and badges

Members earn blessings ✦ for approved contributions (own-family changes count straight away):

| Contribution | Blessings |
|---|---|
| Claim your own box | 5 |
| Add a person | 5 |
| A story (Notes / Story) | 5 |
| Add a photo | 5 |
| Birth or death year, birth or death place, profession, source | 2 each |
| Other details (names, gender) | 1 each |
| Connect two people already in the tree | 3 |
| A Library link, once approved | 3 |
| Invite a relative who then signs in | 10 (to the inviter) |

- **Generation multipliers:** details about Generation 1 ×5, Generation 2 ×4, Generation 3 ×3, Generation 4 ×2.
- **Badges** (kept for good): Root Keeper (10 people), Storyteller (5 stories), Photo Finder (10 photos), Connector (3 invitees sign in). **Family Historian** moves monthly to the leader, who gets a congratulations pop-up once per month per device; admins can't hold it.
- **Special badges** given by hand: Founder of the Jaggi Family Tree (Suraj Parkash Jaggi, with a one-time thank-you pop-up) and Creator of the Jaggi Family Tree (Sunil Kumar Jaggi).
- **Blessings page:** leaderboard (this month / all time; admins are listed), the member's badges and progress, branch totals, and the member's own list of blessings.
- Admins can **Give or take back blessings** with a reason the member sees (e.g. for answering an open question, which is not scored automatically).
- A one-time **Welcome to Family Blessings** pop-up explains the rules; reopen with **How it works** or the **?** by the member's name.
- The member's photo, name, points and badges sit in the header (on phones, beside the logo).
- Not now: prize money or draws.

### 8.7 Family Library

- Library page with videos, articles, documents (8.16) and writing about the Jaggis of Chakwal, grouped by topic buttons, with search. YouTube videos play on the page with automatic thumbnails; other links open on their own site. When a link from another site is pasted, its own preview picture (the one WhatsApp shows) and title fill in by themselves, found by the link-preview function on the server (signed-in members only; it reads public pages and saves nothing); the picture can be changed or cleared under More options. Older links with no picture get one when the admin opens the Library (up to 12 per visit; each link at most once a month on that device). When a website offers no picture (X, Facebook, PDFs), the card shows the headline newspaper style, with the website's name and small logo (from Google's public site-icon service).
- Members **suggest a link** (title, topic, a note, people it is about); the form suggests a topic, and **+ New topic…** adds one. The link waits for admin approval under Review (Approve, Decline, Edit first); the member sees it as Waiting for approval and can withdraw it. Duplicate links are refused.
- Links tagged with a person show on their card under **In the Library**, with **+ Add a link about…**.
- Admin links go in straight away; the admin can edit or remove any link.
- **Members only** (Sunil, 24 Nov 2026): the whole Library, links and Family Album, is for signed-in family members. Visitors have no Library menu item (also not on Help and Ancestors pages), `#/library` asks them to sign in, cards show no "In the Library" for them, and no database policy lets a visitor read a Library row. The "Who can see it" choice is gone from the link form; links are saved as family. Script `supabase/updates/2026-11-24-library-members-only.sql` (rollback alongside), run by Sunil.

### 8.8 Admin tools

**Review:** every waiting change and Library link with exactly what would change; Approve, Decline with note; Recent decisions with Undo.

**Members page:**

- Branch admins: who claimed which box, branch size, who invited them; Remove as branch admin.
- **Missing details:** for each branch admin, how complete their branch is (photo, birth year, year of passing for deceased, birthplace, gender or Living? blank), with Show what's missing; names open the edit form. Each branch admin's card has **Write email**, which opens a draft of their personal email right in that card; **Write emails for everyone ticked** opens a draft in each ticked card. Each email thanks them as branch admin of their named branch and lists only their gaps, with tips only for the kinds of details missing. Drafts can be edited and previewed; nothing is sent until the admin sends it (one at a time, or **Send all open drafts**), and each shows Sent once it has gone. Replies go to the admin.
- Invite someone (with role).
- **Send a reminder email** to Everyone, Not signed in yet, No box claimed, or chosen people; preview before sending; each starts "Dear <first name>," and has a button to the tree.
- Invites list with signed-in status and inviter. **Remove** blocks that person's sign-in (signed out within the hour) but keeps what they added; **Restore** gives back the invite, login and, if unclaimed, their box.
- Members list with role and box. Senior Admins change roles (Member / Admin); the site owner also gets Senior Admin in the same list. Senior Admins and Admins carry a tag beside their name.

**View as (preview a member's view):** the Senior Admin's **Admin ▾** menu has **👁 View as a member** (Senior Admins only since 6 Dec 2026). Pick any member (search by name or email; each row says whether they are a branch admin and of whom, have no box yet, or have not signed in yet) and the whole site is shown as that member sees it: their menu (no Members page; Review only for branch admins), the tree view they land on after signing in, their claim reminder, their chip with blessings and badges, which buttons appear on each card and whether a change would go live or wait for approval, which Family branch only details, photos and marriage dates they can see, and the suggestions waiting on their Review page. A purple strip at the top names who is being viewed, with **Someone else** and **Back to my view**; it lasts until then (also after a reload in the same tab).
It is a preview, not a sign-in as them: the admin's own login is used to read the data, their login is never touched, and the site works out what they may see and change with the same rules as the database. While viewing, every save, photo upload, approval, invite and email is refused with a message, and visits are not logged.

**Emails:** all automatic emails go through Supabase with the family's Gmail sender. The weekly summary email (Mondays 8am Arizona) is paused; occasional reminder emails are used instead.

### 8.9 Ancestors pages and search engines

- A daily job builds a simple public page for each person marked as passed away (Public details only), a list of Ancestors in the menu, and a sitemap for Google.
- The site name in Google is "Jaggis of Chakwal" (titles, site name signals). The site is registered in Google Search Console.

### 8.10 Look and branding

- Banyan theme: teal and gold, pastel branch colours; **light / dark** switch in the menu (remembered per device; follows the device until chosen).
- Header: Jaggis of Chakwal logo (hover or tap to enlarge), search box, a short menu (see "Top menu" below), and the signed-in member's chip (photo, blessings, badges, "?"). The header is identical on every page, including Help and Ancestors; on those pages search opens the person in the tree and Sign in opens the sign-in box on the tree. Ancestors pages keep plain visitor links in their HTML for search engines.
- **Top menu** (Sunil, 24 Nov 2026: too many items; tried on the product site first, then brought here). Wide screens: **Tree · List · Library · Help**, **Review** (with its count) for admins, branch admins and anyone with something to review, then drop-downs: **More ▾** (Dashboard, Ancestors, Export (PDF or GEDCOM); ☾ Dark for visitors), **My account ▾** when signed in (My changes, My blessings, Invite a relative, ☾ Dark / ☀ Light, Sign out), **Admin ▾** for admins (Members; Senior Admins also get Book maker, Ask AI, 👁 View as a member). Visitors: Tree · List · Help · More · Sign in (the Library is for members only). Phones (760 px or narrower): **Tree · List · Library · ☰ Menu**; the menu opens one sheet of big two-across buttons in groups More pages / Me / Admin (Review and Help are in it; its button shows the Review count). The drop-down holding the page you are on is highlighted; a drop-down closes when you pick something, tap elsewhere or press Esc. The group photo page is not in the menu (see 8.14).
- Footer on every page: "© 2026 Jaggi Family and Quantum Nexus LLC. All rights reserved." with the Quantum Nexus mark.

### 8.11 Help

`site/help.html` is the user manual for every feature above, with screenshots. It is updated in the same pull request as each feature change.

### 8.12 Family book maker (Senior Admins, pilot)

Pilot on this site of the printed book service planned in [PRODUCT-REQUIREMENTS.md](PRODUCT-REQUIREMENTS.md) section 5.9. **Book maker** in the Admin menu (`#/book`), admins only while it is tested (Sunil, 20 Nov 2026); Senior Admins only since 6 Dec 2026. Shared book links still open for anyone who has the link, admins included.

- **Make a new book:** choose a design (**Heritage**, **Classic**, **Modern**), a page size (8 × 8, 10 × 10 or 12 × 12 in square; 8.5 × 11 in portrait; 11 × 8.5 in landscape), and where it starts (the whole tree or any person with children: that person, their descendants and spouses). Option to give pages only to people with a photo, story, spouse or children (on by default; everyone else is named on their parents' page and in the chart). Option to add 0.125 in printer's bleed.
- **Built automatically from the tree:** cover (logo, "N generations from …", up to four early photos, optional family edition line), About this book, the family tree chart (indented, branch colours; on one page with its type sized to fill the page, Sunil 20 Nov 2026; split over pages only if it would need type under 5.5 pt), then per generation a title page and one page per person or couple (photo, spouse photo, years, birthplace, place of passing, work, marriages, children, Notes / Story of both), and a back page (logo, copyright and Quantum Nexus mark).
- **Variety (v2, Sunil 20 Nov 2026):** each generation title page shows a **picture tree**: a photo (or initials) and name for every blood descendant of that generation, grouped under their parents (the blood parent with their spouse beside them, Sunil 20 Nov 2026), in one of six styles that changes per generation (banyan with dark name tags, gold medallions, arched frames, tilted snapshots, leaves, gold ribbons); it shrinks itself to fit the page. Every name in a picture tree must always be readable: a name is never covered by a photo or its frame (in the tilted snapshot style a husband's and wife's names sit just under their small frames; Sunil 11 Dec 2026). Person pages rotate through five layouts (photo left, wide photo on top, photo right, round portrait, photo band). Both can be changed per page (**Layout**, **Tree**).
- **More on a page (v2):** **+ Photo** and **+ Text** add extra photos (with captions) or paragraphs to any page; each can be removed.
- **Free placement and deleting (Sunil 20 Nov 2026):** added photos and text boxes can be dragged anywhere within the page area (✥ handle) and resized (corner); their place is saved as fractions of the page area. Any text or photo on any page, the tree's own included, can be deleted with a Delete button that appears beside it; **Undo changes** restores the page.
- **Couples (Sunil 20 Nov 2026):** on a married person's page their photo and their spouse's photo are about the same size, joined by a wedding-rings symbol and "Married" (with the year when known; editable, deletable).
- **Preview as a book (Sunil 20 Nov 2026):** full-screen flip-through of the whole book as printed and bound: the cover alone, then facing pages side by side, turned with a page-turn animation (arrows, ← → keys, click, swipe, slider); one page at a time on phones.
- **Share by link (Sunil 21 Nov 2026, chose "anyone who has the link" over signed-in members only):** 🔗 Share makes a read-only copy of every page as it looks now (finished HTML, photos copied to the public bucket `book-shared` under the link's folder) with a secret link `#/book?view=<token>`; WhatsApp, Email, Copy link and the phone's Share sheet. Anyone with the link turns the pages in the same flipbook, signed in or not; nothing on it can be changed. The share box warns that the copy includes Family branch only details and photos of living people. **Update the shared copy** keeps the link; **Stop sharing** deletes the copy and its photos so the link stops working. Table `book_shares` (admins only); everyone else opens a copy only by its exact token through the `shared_book()` function, so shared books cannot be listed.
- **Heritage design** follows the coffee table book plan: cream pages, deep green and gold, faint banyan, classic serif for names and stories, clean sans for labels; Devanagari and Gurmukhi fonts for Hindi and Punjabi.
- **Editing on screen:** every text on every page can be changed in place; every photo can be replaced (upload up to 15 MB, a tree photo, or none); story, photo and quote pages can be added; pages can be moved, hidden and reset to the tree. Changes are stored on top of the tree, so **Rebuild from the tree** brings in new people and details and keeps the changes. A book never changes the tree.
- **Long stories continue on the next page (Sunil 26 Nov 2026, chose this over keeping every story to one page):** when a person's story (with their spouse's) does not fit their page, the book cuts it at the end of the last sentence that fits (or paragraph, or word) and carries the rest onto automatic **continued** pages right after it ("Continued" and the name at the top, the story in two columns, one column on portrait pages). The cut page ends with "Continued on the next page". Pages are measured on screen, so the PDF, the book preview and share links get the same pages. Continued pages are never saved: they follow the story, are edited on the person's page (clicking the story shows all of it), go away when the story is shortened, and are hidden or moved with the person's page. Text in two columns that spills sideways now counts as too long too. Test: tests/browser/book-continued.cjs.
- **Photo frames and angles (Sunil 26 Nov 2026):** with **Mixed photo frames** ticked in the toolbar (the default), each photo gets its own frame (white border, snapshot, gold line, taped, album corners, rounded, or no border with a shadow) and a slight tilt of up to 3 degrees, like photos placed by hand in an album. The choice comes from the page and the photo's place, so the book looks the same every time it is built. The cover and full-page photos stay straight and plain. Unticked, photos are plain and straight. While editing, each photo has buttons: ✥ drag to move it, ↺ ↻ tilt it 2 degrees, ▢ the next frame, ⟲ put it back, and a corner square to drag it bigger or smaller (30% to 300%). These changes are saved with the book (`edits.pf`, place as fractions of the page), kept in the PDF, the book preview and shared links, and cleared by **Undo changes**.
- **Warnings:** photos that did not load ("photo did not load"), photos under about 150 dots per inch at their printed size ("may print blurry"), text that does not fit its page, and an odd page count.
- **Photo links stay fresh:** "Family branch only" photos (and photos uploaded for a book) are shown through private links that last six hours. A page left open longer gets new links by itself (every few hours, when the tab comes back into view, and as soon as a private photo fails to load), and photos already on screen switch to the new links. **Rebuild from the tree**, making the PDF and sharing a copy also renew the links first.
- **Print-ready PDF:** the browser's print to PDF at the book's exact page size (plus bleed if chosen), one page per page, no editing marks. Best in Chrome or Edge on a computer.
- **Saved in the database** (Sunil chose this over per-device on 20 Nov 2026): table `book_drafts` (title, settings and changes as JSON, who and when), admins only by row-level security; uploaded photos in the private bucket `book-photos`, admins only.
- **Privacy:** a book contains what the admin can see, including Family branch only details; the screen says to keep the PDF within the family. The coffee table book's own approval and opt-out steps are separate (later).
- **Later:** ordering printed copies through a print partner (Lulu, Blurb or Peecho) and payment; opening the book maker to members; per-family editions; more page types (branch chapters, world map, index, QR codes).

### 8.13 AI helper (Senior Admins, pilot)

Pilot on this site of the AI search planned for the product (Sunil approved 20 Nov 2026). **Ask AI** in the Admin menu (`#/ai`), admins only while it is tested; Senior Admins only since 6 Dec 2026 (the edge functions check `senior_admins` too). Uses the Claude API from Supabase edge functions (`ask-tree`, `research-person`); the API key is the Supabase secret `ANTHROPIC_API_KEY` and never reaches the browser.

- **Ask the family tree:** a chat that answers questions from the family's own records only (people, details, Notes / Story, sources, approved Library links, open questions). No web search. Records are read with the asker's own sign-in, so the AI sees exactly what they may see (Family branch only details, maiden names). Names in answers link to the person in the tree. Follow-up questions keep the last few turns. If the records don't say, the answer says so.
- **Find more about this person:** web search about one person: up to 10 searches, and Claude opens and reads up to 5 of the most promising pages in full (web fetch, up to 8,000 tokens each), Sunil, 7 Dec 2026. For someone who has passed away it looks in old newspapers, records, books and obituaries; for someone living it looks in professional profiles, public social media (LinkedIn, Facebook and similar), interviews, articles, awards and news. A full name plus matching work, places, era or relatives counts as a strong match even if the page doesn't mention the family. For someone living (or with a blank "Living?"), a short note pops up first (Sunil, 7 Dec 2026): the search uses the details already in the tree, and only people who can use Ask AI see what it finds (the note does not name the person or say that they are living; Sunil's wording, 7 Dec 2026); **Continue** or **Cancel**. The server refuses a living person unless the page confirms (`living_ok`), and tells Claude to look only for public information about a living person (no addresses, phone numbers or financial details). Sent: the person's own name, years, places and work, and names of parents, grandparents, spouses and children **who have passed away** (other living relatives are never sent). A married woman's maiden name only if the admin ticks it. Optional admin hint. Exactly what was sent is saved with the finding and shown.
- **Findings:** a summary, confidence (high, medium, low) with a reason, sources with links (strong or possible match), suggested details (birth/death year and place, profession), other people mentioned, next steps. Saved in `ai_findings` as **waiting**; the tree is never changed by the AI. The admin ticks what to use (details, the summary into Notes / Story, source links into Sources), which goes in as a normal edit with history, or declines it. Sources can be added to the Library from the finding.
- **Cost limits:** every call is logged with its tokens, searches and cost in `ai_usage`. A daily spending limit (default $2.00, Arizona day) stops the AI when reached. Each answer and finding shows its cost; the page shows today's and 30-day spending. Two model settings (Nov 21): one for Ask the family tree (`model`) and one for web research (`research_model`), each Claude Opus 5.5, Sonnet 5.5 or Haiku 5.5; both default to Haiku 5.5 (Sunil's choice). Measured costs: Opus first question about 10¢ (loading the records), follow-ups 2–3¢, search about 40¢; Haiku well under 1¢ a question, about 6¢ a search. If a model declines a request, Claude's server-side fallback model answers instead.
- **Settings and data:** `ai_settings` (daily limit, model, research_model), `ai_usage`, `ai_findings`; all admins only by row-level security; usage and findings are written only by the edge functions. Rollback in `supabase/updates/2026-11-20-ai-search.rollback.sql` (and `2026-11-21-ai-research-model.rollback.sql` for the second model setting).
- **Later:** open to members (answers already respect each member's own privacy), suggestions to fill gaps (missing spouse or birth year: who to ask, where to look), monthly allowance and charging for heavy use in the product.

### 8.14 Add people from a group photo (was "Faces")

Sunil's idea (22 Nov 2026): from one family photo, give several people their tree photo. Opened from **➕ Add people** at the right end of the "Start tree from" line above the tree and the List (on phones **➕ Add**) › **Choose a group photo**, for signed-in members (since 11 Dec 2026; the card also has **Type a person**: Open my box, or Go to the tree; before that the button said **📷 Add people from a group photo**) (not in a View as preview); also linked from the photo form ("Pick each face from it"). The page (`#/faces`) is titled "Add people from a group photo", has "← Back to the tree", and shows three numbered steps at the top, the current one highlighted and finished ones ticked green: **1 Find the faces**, **2 Say who they are and add them to the tree**, **3 Keep the photo in the Family Album (if you like)**; the album box is headed "Step 3: …". Until 24 Nov 2026 it was the menu item **Faces** (Sunil: the name was not clear and it belongs on the tree).

- **Choose a photo:** the photo is read in the browser only (scaled to at most 2400 px) and never uploaded or stored.
- **Face finding, not recognition:** the faces are found in the browser by the open-source face finder @vladmandic/face-api 1.7.15 (MIT; SSD MobileNet model, about 7 MB loaded from jsDelivr the first time, then cached). Each face gets a numbered box, numbered left to right, row by row. The site never guesses who a face is, and no face data (face prints) is made or kept. Found all 7 faces in Sunil's test photo.
- **Mark or remove:** "Mark a face the site missed" adds a box where you tap; "Not a face? Remove" drops a wrong box; a face can be skipped (not family).
- **Name each face:** pick someone already in the tree (search), or **Add a new person**: choose how they are related to someone in the tree (child, husband or wife, parent, brother or sister; a brother or sister is added as a child of the same parents and needs that person to have a parent in the tree), fill in the usual add form, then the face becomes their photo. If the new person waits for approval, their face can be added after approval.
- **Their photo:** the face opens in the usual photo framer (drag and zoom in the circle), with "Who can see this photo" defaulting to Family branch only (or the person's current setting if they already have a photo; replacing is warned). Saved through the normal `set_photo` change, so the usual rules apply: live straight away for people you look after (and for the admin), otherwise sent for approval; blessings as for any photo; history says "(from a group photo)".
- **After naming:** each face shows Tree photo saved or Sent for approval, with "Fill in their details" (the edit form) and "See in tree". The faces named stay on the page while the site is open.
- **No database changes.** Tests: `tests/browser/faces.cjs` (a stand-in face finder in CI; `FACES_REAL=1 FACES_PHOTO=file` runs the real one).
- **Just name them:** for someone who already has a tree photo, "Keep their photo, just name them here" names them in this photo without changing their tree photo.

### 8.15 Family Album (group photos in the Library)

Sunil (24 Nov 2026): after a group photo is used on the Faces page, offer to keep it in the Library; in a **Family Album** that opens like a book; pointing at a face shows who it is; each picture has where and when it was taken, a description, who added it and when.

- **Keeping a photo:** on the group photo page (step 3), once a face is named, "Keep this photo in the Family Album?" asks for a title, where and when it was taken, and a few words. The whole photo (scaled to at most 2400 px, JPEG) goes to the private storage bucket `library-photos`, as a Library item of kind `photo` (topic "Family photos", a new Library topic) with the named faces (`faces`: person and box as fractions of the picture) and `person_ids`. The admin's go in at once; a member's wait for approval under Review like a suggested link (+3 blessings when approved). If more faces are named afterwards, the admin can "Update the names in the Library".
- **Privacy:** group photos are for signed-in family members only, never public (enforced by the database); the sender and the admin see a photo while it waits. The photo leaves the device only when the member chooses to keep it.
- **The album:** a Family Album tile at the top of the Library (signed-in members) with the count and the latest photos, and the button "+ Add photo to album" below it. It opens as a book: a cover (the family's name, number of photos, a few pictures), then one photo per page in the order added, with title, when · where, the description, "In this photo (left to right)" with links to the tree, and "Added by … on …". Next/Back buttons, swipe on phones, arrow keys on computers, a page-turn movement (off for people who ask for less motion). Album photos are not in the link grid.
- **Add photo to album** (Sunil, 24 Nov 2026: add photos straight into the album without going to the group photo page): the button opens "Add photo to album". The member chooses a photo; the faces are found as on the Faces page; tapping a face lets them name someone already in the tree (optional: some, all or none; "Mark a face the site missed", "Not a face", "Remove the name"). Then title (required), where, when and "About this photo", and "Add to the album" (admin, goes in at once and the album opens at it) or "Send to the album" (member, waits for approval). Naming someone here never changes their tree photo. Same database item and rules as photos kept from the Faces page; no database change.
- **Names on faces:** pointing at a face (or tapping it on a phone) shows the person's name; tapping the name opens them in the tree; "Show all names" shows every name; pointing at a name in the list lights up the face. Names near the edge open inwards.
- **Elsewhere:** a person's card lists the photos they are named in under "In the Library"; `#/library?photo=<id>` opens the album at that photo. The admin, and the member who added a photo, edit its title, topic, where, when and description ("Edit the details") and the names on its faces ("Name the faces"); other members can't (Sunil, 25 Nov 2026; database policy "admin or the sender edits library links" and trigger `_library_own_edit_guard`, script `supabase/updates/2026-11-25-library-sender-edits.sql`). Only the admin approves or removes a photo (its picture is deleted too).
- **Database:** `library_links` gains `kind`, `photo_path`, `faces`, `taken_where`, `taken_when`, `added_by_name`; `url` may be empty for photos; bucket `library-photos` with its own rules; `storage_in_family()` knows the bucket. Script `supabase/updates/2026-11-24-library-photos.sql`, rollback `2026-11-24-library-photos.rollback.sql`. Needs Sunil's OK before it runs on the family database. On this site `storage_in_family()` does not exist (one family), so the script has no such part.
- **Tests:** database rules in `supabase/tests/policy-tests.sql`; screens in `tests/browser/faces.cjs` with a made-up cartoon group photo (`tests/browser/book-photos/group-sample.jpg`), never a real family photo.

### 8.16 Documents in the Library

Sunil (29 Nov 2026): family members can attach a document to the Library, such as a PDF with a family story. Built on this site first; the family product follows once Sunil has tried it.

- **Upload:** "+ Upload a document" on the Library page (beside "+ Suggest a link") and on a person's card under "In the Library" (that person tagged). Accepts one PDF, one Word file (.docx, .doc), or several photos of pages, which the browser puts together into one PDF (one page per photo, A4 wide, at most 2000 px, in file-name order, up to 200 photos). Up to 25 MB. Title (filled in from the PDF's own title or the file name), topic (starts at the new topic "Family stories"), a few words, people tagged. Locked (password) or broken PDFs and other file types get a plain message.
- **Approval and blessings:** as for links: a member's document waits under Review (the admin can read it first, Edit first, Approve, Decline); the admin's go in at once; +3 blessings when approved. A member can withdraw theirs while it waits.
- **Privacy:** documents are always "family" (members only), kept in the private storage bucket `library-docs`, opened with short-lived links.
- **Library card:** a picture of the first page (made in the browser with pdf.js when uploading, `cover.jpg`), title, "PDF · 3 pages · 126 KB", the words, the people; "Read it" (Word files: "⬇ Download"). Search also finds the file name.
- **Reading on the site:** a large window with the topic, facts, who added it and when, the words, the people (links to the tree), "⬇ Download" (saved under its original file name), "Open in a new tab" (the device's own PDF reader), and − / + size (50% to 300%). Pages are drawn by pdf.js (pdfjs-dist 4.10.38, legacy build for older phones, loaded from jsDelivr only when needed) as they scroll into view. Word files: a note and Download.
- **Person card:** documents tagged with someone are listed under "In the Library" (📄) and open in the same window.
- **Database:** `library_links` gains `file_path` (`<id>/document.pdf|docx|doc`), `cover_path` (`<id>/cover.jpg`), `file_name`, `file_type`, `file_size`, `page_count`; kind `document` in the `library_links_kind_ok` rule (family only, fixed file names in the item's own folder). Bucket `library-docs` (private, 25 MB, PDF / Word / JPEG) with rules: the sender or admin stores only that item's file and picture; family members read approved ones, the sender reads theirs while waiting, the admin reads all; removed with the item. Script `supabase/updates/2026-11-29-library-documents.sql` (takes a safety copy of the Library table first), rollback `2026-11-29-library-documents.rollback.sql`.
- **Tests:** database rules in `supabase/tests/policy-tests.sql`; screens in `tests/browser/library-docs.cjs` (a made-up PDF; `DOC_PDF=file` uses a real one for previews).
### 8.17 Storage limits for the site owner

Sunil (29 Nov 2026): a dashboard of the storage limits, visible only to him, even though others are admins. First built here as a Storage page (PR #59); the same day Sunil asked for **one** dashboard for both of his sites, so the numbers moved to the **Owner dashboard** on the family product (`app.sjaggi.com/owner.html`, its requirements 8.18).

- **Who:** only the site owner (table `site_owners`, row security on and no policies, so the website can neither read nor change it; function `is_site_owner()`). The owner gets **🔒 Owner dashboard** under My account (phone: ☰ Menu › Me), which opens the Owner dashboard in a new tab. Everyone else, admins included, gets no menu item; typing `#/storage` shows "This page is only for the owner of the site." (for the owner it points to the dashboard). Hidden while using "View as a member".
- **How the dashboard reads this site:** `owner_storage_report_by_key(k)` returns `_storage_report()` (files against 1 GB, database against 500 MB, files per bucket, 10 biggest files: storage numbers only, no names or family data) to whoever has the private key `owner_report_key` in `app_secrets`, and refuses everyone else. The key is copied once into the product's Edge Function secret `JAGGI_OWNER_KEY`. `owner_storage_report()` (owner only) stays for checks.
- **Warning email:** a daily check at 7:00 Arizona time (pg_cron job `storage-alert`, server function `storage-alert`, key in `app_secrets`) emails the owner the first time in a month that files or the database pass 80%; `storage_alerts` remembers what was sent. Meters on the dashboard: yellow from 70%, red from 90%.
- **Database:** `supabase/updates/2026-11-29-owner-storage.sql` (owner, report functions, warning email; rollback included) and `2026-11-29-owner-dashboard-key.sql` (the key and the keyed function; rollback included). Both add only.
- **Tests:** `supabase/tests/site-owner-tests.sql`; `tests/browser/storage.cjs` (link for the owner only).

### 8.18 How are we related?, life timeline and the mistake checker (10 Dec 2026)

Built first on the family product (from the review of Geni) and brought here at Sunil's ask (10 Dec 2026: "let's move all changes to the jaggi site too"). The tree records only years, so all three work with years.

- **How are we related?** (`#/related?a=&b=`, More menu, and **🔗 How are we related?** on every card; with a claimed box the card fills in the viewer as the first person). Any two people: one sentence each way ("X is Y's great-aunt" / "...great-niece"), the chain of people between them with each step (her mother, his daughter), the closest shared ancestor in gold, names open the card. Words: parent/child, brother/sister and half-, grand- and great-grand- to any depth, uncle/aunt and nephew/niece (great-), cousins with degree and removal, husband/wife, son/daughter-in-law, father/mother-in-law, brother/sister-in-law, stepson/stepdaughter; longer marriage chains say "connected through marriage" and show the path. Uses all parent links (adoptive and step too) and only what the viewer can see. Swap, Use me.
- **Life timeline** on each card (open by default, folds away): born (with place), marriages (and divorce), children and grandchildren born, younger brothers and sisters born, parents, brothers and sisters, spouse and children who died during their life, death (with place); age at each event. Shown when there are two or more events.
- **Dates that don't fit** on the Dashboard: ⚠ died before born, birth year in the future, child born before or the same year as a parent, born after the mother died or more than a year after the father died, married before birth or after death; ? lived past 110, marked living but over 105, parent under 13, mother over 55 or father over 80 at a birth, married under 16. One year either way is allowed because only years are kept. Adoptive, step and foster parents are skipped for the after-death and age checks.
- Code: `site/js/kin.js` (logic), `site/js/related.js` (page, card button, timeline). Tests: `tests/kin.test.mjs`, `tests/browser/related.cjs` (with the made-up sample family in `tests/browser/fixtures/sample-family.json`, as are the Help pictures for these parts). Help sections 4 and 9. No database change.

### 8.19 Coming up, exact dates and reminder emails (10 Dec 2026)

Also from the family product (its 8.24), brought here at Sunil's ask the same day.

- **Coming up** card at the top of the Dashboard: **🎂 Birthdays and anniversaries this week** (next 7 days, today first, age they turn when the birth year is known; living people and living couples still together only; 29 February shows on 28 February in other years; signed-in family only), and **This year**: living people turning 18, 21, 25, 30, 40, 50, 60, 65, 70, 75, 80, 85, 90, 95 or 100 and over; wedding anniversaries 10, 20, 25, 30, 40, 50, 60, 65, 70, 75; remembrance (100, 125, 150 years since birth; 10, 25, 50, 75 years since death). From November, next year's list too. Names open the card; everyone sees this part from the years they can see.
- **Exact dates next to the years** in Edit's Life section: **Birth date** and **Death date** each show year, month and day on one line, and **Married to <spouse>: wedding date** (year, month, day) for each marriage (married, widowed, divorced or separated; not partners). Can be added for people who have died (family history). Month and day are saved straight away with the form (not sent for approval). Any signed-in member adds them; whoever added a date, the person's (or either partner's) branch admin, or the admin changes or removes it. The marriage year is part of the tree: only the admin or a branch admin of either partner changes it (`set_marriage_year()`). The card shows **🎂 Birthday** (Add birthday / Change), "Died on", and the wedding day next to the spouse ("m. 12 December 2008").
- **Privacy:** month and day live in their own tables, `birthdays`, `death_days`, `anniversaries`, seen by signed-in family members only, never visitors, the Ancestors pages, the PDF or the GEDCOM file.
- **Wider Add / Edit form on a computer:** from 900 px wide the form is up to 1080 px and two columns (Name and Life left; Work and story, Sources and certainty, Privacy right), short month names, slightly smaller fields. Phones keep one column.
- **Reminder emails:** **My account › 📧 Reminder emails** (also **📧 Get these by email** on the Coming up card): **Every Monday**, **On the 1st of each month** or **No emails** (the default), with **Show me a sample**. Sent about 7 a.m. Arizona time by the `coming-up` function (daily pg_cron job `coming-up-emails`, key `reminders_key`) from the site's Gmail sender as "Jaggi family tree", to the member's sign-in email; none when nothing is coming up; removed members get nothing. Each email has **Stop these emails** (`?stop-reminders=<token>`, works without signing in) and a List-Unsubscribe header. Only what that member could see on the site is used (`visible_people_for()`). Once on, the Coming up card says **✅ You get these by email every Monday** with **Change** and **🔕 Turn off emails**. Table `reminder_emails`: each member sees and changes only their own row.
- **Database:** `supabase/updates/2026-12-10-dates-and-reminders.sql` (+ rollback), after deploying `coming-up` (verify_jwt off). Until it is run, exact dates and reminder emails stay hidden and the rest works. Tests: `supabase/tests/birthday-tests.sql`, `anniversary-tests.sql`, `tests/coming-up.test.mjs`.
- Also fixed: after adding a parent above the top person, the tree always moves to the new top (a timing bug).
- Not built: text messages or WhatsApp; memories and comments on a person.

## 9. Hosting and technical requirements

| Part | Service | Cost |
|---|---|---|
| Website | GitHub Pages from the public repository `skjaggi/Jaggis-from-Chakwal-family-tree`, deployed by GitHub Actions; plain HTML, CSS and JavaScript, no build step | Free |
| Address | familytree.sjaggi.com (sjaggi.com forwards there). The sjaggi.com email (Turbify) must not be disturbed: never change MX records. | Domain already owned |
| Sign-in, database, photos, emails | Supabase free tier: Postgres with row level security, storage buckets, edge functions (`send-invite`, `send-reminder`, `remove-member`, `visitor-stats`, `weekly-summary`, `ask-tree`, `research-person`, `link-preview`, `storage-alert`) | Free |
| AI helper (pilot) | Claude API (Anthropic), pay as you go, key in the Supabase secret `ANTHROPIC_API_KEY`; daily spending limit set on the Ask AI page | About 1–4¢ a question, 20–50¢ a web search |
| Email sender | A separate family Gmail account through Gmail SMTP and an app password. Sending from an @sjaggi.com address is a later option. | Free |
| Visitor count | GoatCounter (`jaggis-chakwal`) | Free |

- **Fresh styles after an update** (Sunil, 24 Nov 2026: a phone showed the site without its styles after an update): every page checks that its styles loaded (`--css-ok` in app.css); if not, it fetches them fresh and reloads once. GitHub Pages cannot set its own caching rules (it already asks browsers to check again after 10 minutes).
- A GitHub Action reads the database every three days so the free Supabase project does not pause.
- Database changes are applied as reversible SQL with a rollback script and a backup; data is never deleted without Sunil's go-ahead.
- Tests run on every pull request: database (schema, privacy rules, approval flow) and browser (Playwright against a fake backend).

**Quality**

- Works on current iPhone and Android browsers and desktop Chrome, Safari, Edge and Firefox; phone-friendly first.
- The tree loads quickly on a phone (about 100 people today).
- English only; names accept any characters so Gurmukhi or Devanagari can be added later.

## 10. Decisions

| Date | Decision |
|---|---|
| 12 Nov 2026 | Living people's details default to Branch only; deceased to Public. *(Replaced on 17 Nov.)* |
| 12 Nov 2026 | GEDCOM export in version 1, import in version 2. |
| 12 Nov 2026 | A member's branch is their own line plus their spouse's line; branches start at Generation 4. |
| 13 Nov 2026 | Sign-in by email code or link, no passwords. |
| 13 Nov 2026 | Birth and death are recorded as years only. |
| 13 Nov 2026 | Spouses in their own smaller box (layout C); compact layout by default. |
| 13 Nov 2026 | Branch admins brought forward to version 1: claiming a box makes you branch admin of your own family; removals are admin only. |
| 14 Nov 2026 | Scroll view is the only tree view. Site moved to familytree.sjaggi.com. Any signed-in member can invite. |
| 15 Nov 2026 | Blessings rules as in 8.6; no prize money or weekly emails for now. Gender and Living? required. |
| 15 Nov 2026 | The two Sanjeev Kumar Jaggi and the two Gagan Jaggi are different people. |
| 16 Nov 2026 | Members must claim their box before making changes. |
| 17 Nov 2026 | Sunil: new details and photos default to Family branch only for everyone, including the deceased (replaces the 12 Nov rule). Marriage dates public only when both spouses have passed away; adoption labels hidden from visitors for living children. |
| 17 Nov 2026 | Family Library with admin approval. Missing details reminders per branch admin (core fields as in 8.8). Help page updated in every feature pull request. |
| 19 Nov 2026 | Sunil: the admin can view the site as any member (a read-only preview) from the top of the site. |
| 19 Nov 2026 | Sunil: the tree opens on the signed-in member's own line (path down to them, them and their descendants open, other branches closed). |
| 20 Nov 2026 | Sunil: members (not visitors) get a "Start tree from" drop-down of people with children, with a generation badge and clickable ancestor path; married-in spouses still shown. The start line and the "you are here" bar share one line. |
| 20 Nov 2026 | Sunil (later the same day): remember the member's last starting person and open the tree from it next time; picking Bhanna Mal Jaggi goes back to opening on their own line. |
| 20 Nov 2026 | Sunil: pilot the automatic family book maker on this site, admins only while testing; book changes saved in the database. |
| 20 Nov 2026 | Sunil: book pages should vary from page to page, allow more photos and text on a page, and each generation page should have a picture tree in a different style per generation. |
| 20 Nov 2026 | Sunil: added photos and text can be moved anywhere on the page; any text or photo in the book can be deleted; a full book preview with page turning. |
| 20 Nov 2026 | Sunil: on a married person's book page, the spouse's photo is about the same size, with a ring symbol showing they are married. |
| 21 Nov 2026 | Sunil: a finished book can be shared by WhatsApp or email as a read-only link; anyone who has the link can open it (not only signed-in members). |
| 18 Nov 2026 | Name fields relabelled "Last name at birth" and "Married last name / other names". This requirements document lives in the repository and is updated in every feature pull request. |
| 25 Nov 2026 | Sunil: yes to automatic preview pictures for Library links from other sites (product first, then here); the "how other families host their tree" question is closed; fix the "bussiness" typo for Tapashi Ram Jaggi. |
| 24 Nov 2026 | Sunil: the top menu had too many items. Keep Tree, List, Library, Help (and Review) on top and put the rest under More, My account and Admin; on phones one ☰ Menu sheet. "Faces" becomes a button on the tree, "Add people from a group photo", with numbered steps. Tried on the product site first; Sunil tested it there and asked for the same here (24 Nov 2026). Ancestors goes under More. |
| 24 Nov 2026 | Sunil: Faces from a group photo, the Family Album (opens like a book, names on faces, where and when, who added it) and "+ Add photo to album" were tried on the product site first and then added here. Album photos are for signed-in family only. |
| 24 Nov 2026 | Sunil: the Library and photo albums must not be visible to visitors, on both sites. Visitors no longer see the Library at all. |
| 29 Nov 2026 | Sunil: family members can upload documents (PDF family stories) to the Library, with admin approval; on this site first, then the family product. |
| 7 Dec 2026 | Sunil: AI web research ("Find more with AI") also for living family members, after a short pop-up note that the search uses details already in the tree; no permission step. Other living relatives are still never sent. |
| 6 Dec 2026 | Sunil: a new **Senior Admin** role above Admin, on this site only, for Sunil and Suraj (more allowed); Sunil stays site owner. Only Senior Admins make or remove admins and use Book maker, Ask AI and View as a member. Admins keep everything else: the whole tree with no approval, removals, Members and the full Review page (approve anything waiting). Everyone can still invite; branch admins still come from the box they claim; shared book links work for anyone with the link. |
| 10 Dec 2026 | Sunil: bring the family product's new features to this site too: How are we related?, life timeline, Dates that don't fit, Coming up, exact dates (birthday, day of death, wedding date) for living and deceased, reminder emails, and the wider two-column Edit form. |
| 30 Nov 2026 | Sunil (from the product's Cooper test): married-in husbands and wives in Start tree from (starting from the couple); the father's line first when both parents are equal; the tree follows a new top. |
| 11 Dec 2026 | Sunil: on generation pages of the book, the names under the small husband-and-wife photos were hidden behind the photo frames; every name must show. Same fix on this site as on the family product. |
| 11 Dec 2026 | Sunil: in every family, children are shown oldest on the left to youngest on the right (oldest on top in a column), on the tree and in the book, and re-order themselves when an older child is added later; same on this site as on the family product. |

## 11. Open questions

- [x] Automatic preview pictures for non-YouTube Library links: answered 25 Nov 2026, yes. Built on the family product first, then brought here on 26 Nov 2026.
- [x] Future version: how other families host their own tree: answered 20 to 24 Nov 2026. It is one shared platform, the family product at app.sjaggi.com, with this site as its first family later on. Only the brand name and the selling company are still open, and neither is needed before spring 2027. The latest plan is in the product's own repository.
- [x] Profession typo "bussiness" for Tapashi Ram Jaggi: answered 25 Nov 2026, change it to "Business" (a one-word change to his record in the live database).

No open questions right now.

## Change log

Newest first. Each feature pull request adds a line.

| Date | Pull request | Change |
|---|---|---|
| 11 Dec 2026 | | **➕ Add people** button on the tree (as on the product site) replaces 📷 Add people from a group photo; it opens one card: Type a person (Open my box) and From a group photo. Help section 6. No database change. |
| 11 Dec 2026 | | **Book: couple names always show** (generation pages): in the tilted snapshot picture tree, the names under the small husband-and-wife photos were hidden behind the white frames; they now sit just under the frames, and in every tree style names are drawn on top of photos. Help section on the book. No database change. |
| 11 Dec 2026 | | **Children oldest first** (8.1, from the family product): brothers and sisters ordered by birth date, oldest on the left (oldest on top in a column), on the tree, list, person card, book and GEDCOM export (which wrote children in random order before). Children with no birth year keep their place. Help 4. No database change. |
| 11 Dec 2026 | | **Second parent when a husband or wife is added later** (5.4, 8.4, from the family product): Add spouse offers "Also a parent of"; Dashboard row "Only one parent linked, but that parent is married" with Add-as-parent buttons. Data fix `2026-12-11-link-second-parents.sql` (run by Sunil, 20 children linked; rollback included). Help 5 and 9. |
| 11 Dec 2026 | | **GEDCOM from one person down** (8.5, from the family product): Export page choice "One person and everyone below them" with a Start from list and an in-laws tick box; **⬇ Family file from here** on person cards. Help section 9. No database change. |
| 7 Dec 2026 | | **Find more with AI for living family members** (Sunil). The button is on every card; for someone living a short note pops up first (Continue / Cancel). Only that person's own details are sent, plus relatives who have passed away. Help section 11. Edge function `research-person` redeployed; no database change. |
| 7 Dec 2026 | | **Find more with AI goes deeper** (Sunil): 10 searches instead of 5, reads up to 5 pages in full, looks at public social media and professional pages for living people, and counts name plus matching work as a strong match. |
| 6 Dec 2026 | | **Senior Admin** role above Admin (Sunil). Only Senior Admins make or remove admins (Members page, invites) and see Book maker, Ask AI and 👁 View as a member; admins keep Members, Review and the whole tree. The site owner makes or removes Senior Admins on the Members page and is always one. Enforced in the database. Help sections 4 and 11. Database script 2026-12-06-senior-admins.sql (rollback included); edge functions `ask-tree` and `research-person` redeployed. |
| 30 Nov 2026 | | **Start tree from** also lists married-in husbands and wives ("Name (with Partner)"), starting the tree from the couple. When both parents are otherwise equal, the child is drawn under the parent with the same last name at birth, then the father. Adding someone above the top moves the tree up to them. Help section 4. No database change. |
| 29 Nov 2026 | | **One Owner dashboard for both sites** (Sunil). The storage numbers moved to the Owner dashboard on app.sjaggi.com, next to the family product's; **My account › 🔒 Owner dashboard** opens it. This site gives its numbers to the dashboard through a key-protected function (storage numbers only). Help section 11. Database script 2026-11-29-owner-dashboard-key.sql (rollback included). |
| 29 Nov 2026 | | **Storage page for the site owner** (Sunil asked for a storage-limits dashboard only he can see). New Site owner role above Admin; **My account › Storage** shows files against 1 GB, database against 500 MB, a link for monthly downloads, space by kind of file and the biggest files; yellow at 70%, red at 90%; a daily check emails the owner at 80%. Admins and members can't see it (enforced by the database). Help section 11. Database script 2026-11-29-owner-storage.sql (rollback included) and new server function `storage-alert`. |
| 29 Nov 2026 | | **Documents in the Library** (Sunil asked to attach a PDF family story). "+ Upload a document": a PDF, a Word file or photos of pages (made into one PDF), up to 25 MB, with title, topic (new topic "Family stories"), words and people. Waits for the admin's approval like a link (+3 blessings). Members only, private storage. The card shows the first page; the document opens on the site page by page, with Download. Also on tagged people's cards. Help section 10. Database script 2026-11-29-library-documents.sql (rollback included). |
| 26 Nov 2026 | | Book maker, from the family product: long stories carry on onto continued pages; mixed photo frames and slight tilts; tilt, move, resize or change the frame of any photo. |
| 26 Nov 2026 | | **Pictures on Library link cards** (from the family product; Sunil asked for a picture or headline on every card). Pasting a link fills in the website's own preview picture and title (new link-preview function). Older links get their picture when the admin opens the Library. Links whose website offers none (X, Facebook, PDFs) show the headline in large print with the site's name and small logo. Help section 10. No database change. |
| 25 Nov 2026 | | Open questions (section 11) answered by Sunil and closed. No change to the site. |
| 25 Nov 2026 | | **The person who added an album photo can edit it too** (from the family product; Sunil asked for it on both sites). Besides the admin, the member who added a photo gets **Name the faces** and **Edit the details** on its page; other members don't. Only the admin approves or removes. The database enforces it: update policy "admin or the sender edits library links" (photos only) and trigger `_library_own_edit_guard`. Help section on the Family Album. Database script 2026-11-25-library-sender-edits.sql (rollback included). |
| 25 Nov 2026 | | **Name the faces afterwards** (from the family product; Sunil asked to bring it here). Each Family Album page has **Name the faces** for the admin: the photo opens with its names, faces nobody named are found again, and names can be added, changed or taken off; only the names change. Names on faces show the first name only, and a name never blocks a tap on the face beside it. Help section on the Family Album. No database change. |
| 24 Nov 2026 | | **Fresh styles after an update.** Each page (tree, Help, Ancestors) checks that its styles loaded; if a browser kept an old copy, it fetches them fresh and reloads once. GitHub Pages already tells browsers to check again after 10 minutes. No database change. |
| 24 Nov 2026 | | **Shorter top menu** (as on the product site). Tree, List, Library, Help and Review on top; More ▾ (Dashboard, Ancestors, Export), My account ▾ (My changes, My blessings, Invite a relative, light/dark, Sign out) and Admin ▾ (Members, Book maker, Ask AI, View as a member). Phones: Tree, List, Library and a ☰ Menu sheet of big buttons. The Faces menu item is now the tree's **📷 Add people from a group photo** button, and its page shows three numbered steps. Help updated. No database change. |
| 24 Nov 2026 | | **Library for family members only.** Visitors no longer see the Library (menu on every page including Help and Ancestors, the page, the card section); no database policy lets them read Library rows; the link form no longer offers "Everyone". Help section 10. Database script 2026-11-24-library-members-only.sql. |
| 24 Nov 2026 | | **Faces and the Family Album** (from the product site). Faces page: pick each face in a group photo as that person's tree photo, or add them as someone new. Family Album in the Library: keep the group photo with names on the faces, or tap **+ Add photo to album** to add any family photo (naming people optional) with title, where, when and a description; opens like a book; point at or tap a face to see the name. New Library topic "Family photos". Help sections 6 and 10. Database script 2026-11-24-library-photos.sql. |
| 21 Nov 2026 | | Book maker: **Share** a book by a secret link (WhatsApp, Email, Copy link); anyone with the link turns the pages read-only; Update the shared copy and Stop sharing. New `book_shares` table, `shared_book()` function and `book-shared` bucket. |
| 21 Nov 2026 | | Behind the scenes, no visible change: the email and visitor functions (send-invite, send-reminder, weekly-summary, visitor-stats, remove-member) take the site address, sender name, email footer and visitor counter from one file, supabase/functions/_shared/family.ts. Each function picks this up the next time it is deployed; the wording is identical. |
| 21 Nov 2026 | | Behind the scenes, no visible change: the Founder and Creator badges and the branch level (generation 4) also come from site/js/family.js. The database keeps its own branch level in public.branch_level(), also 4. |
| 21 Nov 2026 | | Behind the scenes, no visible change: the Jaggi-specific words, logo, copyright, Library topics and email wording now come from one family settings file, site/js/family.js (first step of the commercial product plan, phase 0). |
| 21 Nov 2026 | #42 | AI helper: separate model choices for Ask the family tree and web search, both Claude Haiku 5.5 by default; cost notes updated from real use; names in bold headings are links. |
| 20 Nov 2026 | | **AI helper pilot** (admins): Ask the family tree (answers from the tree only) and Find more about this person (web search, people who have passed away only, findings wait for the admin), with a daily spending limit and cost shown. |
| 20 Nov 2026 | | Book maker: couple pages show both photos the same size joined by wedding rings and "Married". |
| 20 Nov 2026 | | Book maker: **A page for everyone** switch in the book's top bar (the "only people with a photo, story, spouse or children" choice can now be changed after the book is made). |
| 20 Nov 2026 | | Book maker: drag and resize added photos and text, delete any text or photo, and **Preview as a book** (flip through facing pages). |
| 20 Nov 2026 | | Book maker: the tree chart fits on one page with its type sized to fill it; picture trees show both parents (the spouse beside the blood parent). |
| 20 Nov 2026 | | **Book maker v2:** picture tree on every generation page (six styles), five rotating person page layouts, + Photo and + Text on any page. |
| 20 Nov 2026 | #33 | The member's chosen starting person is remembered in their browser and used next time; picking the top ancestor clears it. |
| 20 Nov 2026 | #25 | Help section 4: labelled pictures of the Start tree from line (desktop and phone); help pictures retaken with the new line. |
| 20 Nov 2026 | | **Family book maker** (admins, pilot): Heritage, Classic and Modern designs, sizes up to 12 × 12 in, built from the tree, edited on screen, warnings, print-ready PDF; new `book_drafts` table and `book-photos` bucket. |
| 20 Nov 2026 | | Started the product requirements for a generic family tree product any family can set up ([PRODUCT-REQUIREMENTS.md](PRODUCT-REQUIREMENTS.md)). No change to this site. |
| 20 Nov 2026 | | **Start tree from** drop-down for members, with "Gen N · N generations above" badge and ancestor path; start line and "you are here" bar combined into one line. |
| 19 Nov 2026 | | View as opens on the viewed member's own line; members not yet claimed open on their invitation's box. |
| 19 Nov 2026 | #22 | Admin **View as**: preview the site as any member (menu, landing tree, buttons, edit rights, branch-only details); nothing is saved or sent while viewing. |
| 19 Nov 2026 | #21 | Tree opens on the signed-in member's own line. |
| 18 Nov 2026 | #18 | Help and Ancestors pages show the same top bar as the tree (search, full role-aware menu, light/dark, Sign out, member chip). |
| 18 Nov 2026 | #14 | Requirements brought up to date with everything shipped since 12 Nov and moved into the repository. |
| 18 Nov 2026 | #15 | Privacy: marriage dates and adoption labels hidden from visitors; default Family branch only; warning when Public is chosen for a living person. |
| 18 Nov 2026 | #13 | Missing details: write and send each person's email from their own card. |
| 18 Nov 2026 | #11 | Name field labels: Last name at birth, Married last name / other names. |
| 17 Nov 2026 | #12 | Members: Missing details review with personal reminder emails. |
| 17 Nov 2026 | #10 | Help brought up to date. |
| 17 Nov 2026 | #7, #8, #9 | Family Library, suggested topics, + New topic. |
| 16 Nov 2026 | #6 | One site name, Jaggis of Chakwal, for Google. |
| 16 Nov 2026 | #4 | Branded PDF export. |
| 16 Nov 2026 | #5 | Claim your box first. |
| 16 Nov 2026 | #3 | Members page shows "Not signed in yet" correctly. |
| 15 Nov 2026 | | Blessings and badges, header chip, required Gender and Living?, duplicates rework, Founder and Creator badges. |
| 14 Nov 2026 | | Light/dark, scroll view only, logo and footer, familytree.sjaggi.com, removing members. |
| 13 Nov 2026 | | Version 1 launched: tree, search, sign-in, approvals, photos, dashboard, export, branch admins, analytics, Ancestors pages. |
