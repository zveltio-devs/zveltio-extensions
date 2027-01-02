# Cloud Storage

A library of documents with addresses that do not change, and a drive over the files stored
in Zveltio, with older versions, favorites and rules that delete old files.

## The document library

For documents that are replaced from time to time and that others link to: price lists,
decisions, forms, reports.

- **Documents → Add a document**: a file, and if you want a title, a category, a number, a
  date and who issued it. Its address is made from the file's name: `Price list 2027.pdf`
  answers at `/ext/storage/cloud/d/price-list-2027.pdf`.
- **Upload a new version** puts another file at the same address. The last 10 versions
  stay behind it (open the document), and **Bring back** makes one of them current again.
- **Upload several**: up to 30 files. A file whose name a document already has will be its new
  version, the others will be new documents. You see the list before anything is added.
- **Change the address** gives a document another one. The old ones keep leading to it.
- **Publish** and **Withdraw** decide whether the address answers. A document starts as a
  draft. Colleagues who may read the library see drafts too.
- **Categories** hold other categories. One that still holds something is not deleted.

Files up to the installation's upload limit.

### Open it to visitors

Nothing is open to visitors until an administrator does all of these, in Studio:

1. **Row Security → New policy**: collection `cloud_documents`, role `public`, field `status`,
   equal to the static value `published`. Do this first: without it, step 3 shows visitors the
   titles of drafts.
2. **Column Security**: collection `cloud_documents`, column `earlier`, role `public`, not
   readable. It holds the names of the earlier files.
3. **Permissions**: give the role `public` the right `read` on `cloud_documents` and, to show
   categories, on `cloud_document_categories`.
4. **Collections → `cloud_documents` → Schema**: on `file`, press **Open its files to readers of
   the record**, then **Open**. Leave `earlier` closed.

After **Withdraw** the address answers 404. A link somebody had just opened works for up to 15
minutes more.

### A list on your website

In **Pages**, add a data block over `cloud_documents`, with the layout that draws one block for each
record. Put in that block a link to `/ext/storage/cloud/d/{{name}}` with the text `{{title}}`. Sort by
`document_date`, filter by `category_id` for one category, and fill in **Search box** to let visitors
search (Pages 2.19.0).

Another website reads `GET /api/data/cloud_documents?search=…&sort=document_date&order=desc`,
without a sign-in. Add its address to `CORS_ORIGINS`.

### What it does not do

- No approval before publishing, and no publishing or withdrawing on a set date.
- It does not search inside the files.
- A deleted document is gone, with its versions. There is no trash.
- A file added from a folder of the Drive is still in that folder: a retention rule there
  deletes it from the library too.
- A file in the library can be read by every member of the organisation, drafts included.

## The drive

- **Drive**: folders, **Upload**, share with the firm or keep for yourself. Deleting a
  folder moves what is in it to the root; no file is deleted.
- **Versions → Upload a new version** of a file. **Restore** makes an older one the
  newest; nothing is lost. The last 20 versions are kept; an older one is deleted with
  its file, unless one of the 20 was restored from it.
- **Favorites** are yours alone.

## Rules that delete

**Retention → New retention rule**: a folder, an age in days and, if you want, an
extension.

**The files are deleted for good, whoever uploaded them.** A rule is off until you
turn it on, and an administrator must first approve what the extension asks for in
**Marketplace**. An active rule runs every night, or at once with **Apply the active
rules now**. It looks only in that folder, not in the ones inside it.

**Deleted by rules** shows how many went each night, and what stopped a rule. Each
version of a file is a file of its own, with its own age.
