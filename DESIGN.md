# CDADMS design

## Look and feel
A modern records office: calm, spacious, confident. Polish comes from spacing,
alignment and consistency, not decoration.

## Colors (define as CSS variables / Tailwind theme)
- App background `#F4F6F8`, surface `#FFFFFF`, border `#E3E8EF`
- Sidebar `#0F2A43`, sidebar text `#C7D5E3`, active item `#1C4268` with white text
- Text `#16202E`, muted `#5A6677`
- Primary `#1D5FD1`, hover `#174DAB`, soft `#E8F0FD`
- Badges (text on background): success `#146C43` on `#E3F4EA`,
  warning `#8A5300` on `#FDF1DC`, danger `#B42318` on `#FDE8E6`

## Type
- Inter for English, Noto Sans Ethiopic for Amharic, both stored in the project
- Page title 24/32 semibold, section title 18/28 semibold, body 15/24, label 13/18 medium
- Line height at least 1.6 for Amharic text; tabular numbers in tables and statistics

## Shape and space
- Spacing: 4, 8, 12, 16, 24, 32px
- Radius: cards 12px, buttons and inputs 8px
- Cards: 1px border, shadow `0 1px 3px rgba(16,32,46,0.08)`, padding 24px

## Components
- Icons: Lucide, 18px, always beside a text label
- Buttons and inputs 40px high; visible focus ring in primary color
- One primary button per screen; others outlined
- Tables: 52px rows, light grey header, row hover, file type icon, status badge
- Upload: large dashed drop zone, then a file list with progress
- Empty state: icon, one sentence, one button. Loading: skeleton rows

## Pages
- Shell: 240px sidebar, top bar with search and user menu, content max 1200px
- Dashboard: four statistic cards, documents-by-year bar chart, recent activity
- Archive: filter bar, table, pagination
- Document: PDF viewer (two thirds), details and OCR text tabs (one third)
- Login: centered card with company name

## Avoid
Gradients, glass effects, heavy shadows, more than one accent color, fake data
presented as real, anything loaded from the internet.
