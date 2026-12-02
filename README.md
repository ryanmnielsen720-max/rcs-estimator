# RCS Estimator

Landscaping estimate and design web app for RCS Lawn Service.

- React + Vite + TypeScript, hosted on Vercel
- Supabase (project "RCS Estimator") for logins and data
- Leaflet + Geoman for the satellite map designer
- @react-pdf/renderer for the customer quote and internal sheet

## Run locally

```
npm install
npm run dev
```

`.env` holds the Supabase URL and publishable key (safe to ship to the browser).
Access is limited to emails in the `allowed_users` table.
