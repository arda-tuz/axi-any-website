# templates: The gallery of templates

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| template-search | Search the gallery | `/latex/templates`, the search box | `overleaf-axi templates search <words>` | covered | fixtures: search, page-templates; test: "the gallery is searched, listed by age or tag, and names its tags"; live: 2026-12-23 |
| template-list | Go through the newest or those of a tag | `/latex/templates/recent`, `/gallery/tagged/<tag>` | `overleaf-axi templates list`, `overleaf-axi templates tags` | covered | fixtures: gallery-recent, gallery-tag, page-templates; test: "the gallery is searched, listed by age or tag, and names its tags"; live: 2026-12-23 |
| template-view | See a template with its source | `/latex/templates/<name>/<id>` | `overleaf-axi templates view <template>` | covered | fixtures: gallery-item; test: "a template is shown with its source, its PDF saved, and made into a project"; live: 2026-12-23 |
| template-pdf | Save its PDF | A template, View PDF | `overleaf-axi templates pdf <template>` | covered | fixtures: template-pdf; test: "a template is shown with its source, its PDF saved, and made into a project"; live: 2026-12-23 |
| template-use | Make a project of it | A template, Open as template | `overleaf-axi templates use <template>` | covered | fixtures: template-use; test: "a template is shown with its source, its PDF saved, and made into a project"; live: 2026-12-23 |
