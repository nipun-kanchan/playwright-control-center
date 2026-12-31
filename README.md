# Playwright Control Center (React + Node)

A local starter dashboard for dispatching Playwright tests through GitHub Actions and viewing workflow runs/artifact metadata.

## Requirements
- Node.js 20 LTS or newer
- npm
- GitHub repository with Actions enabled
- Fine-grained GitHub personal access token (repository access; Actions read/write)

## Install and run in VS Code
```bash
npm install
cp .env.example .env
npm run dev
```
Open the Vite URL shown in the terminal (normally http://localhost:5173). The API server runs on http://localhost:4000.

## GitHub configuration
In the UI open **GitHub configuration** and provide:
- Token
- Owner (user or organization)
- Repository
- Workflow file name, e.g. `playwright.yml`
- Branch/ref, e.g. `main`

The token is held in the local Node server's memory only. It is not persisted to disk or browser local storage and is lost when the server restarts. For a shared or deployed application, implement authenticated users and encrypted secret storage (or use a server-side secret manager). Never expose a PAT in frontend code or commit it.

## Workflow contract
Copy `examples/playwright.yml` into `.github/workflows/playwright.yml` in your test repository, then adjust install/build/test commands to match that repository. The UI dispatches `workflow_dispatch` inputs named `grep` and `project`.

The workflow uploads `playwright-report` and `test-results` artifacts. The Reports tab currently displays workflow outcomes and artifact metadata. It does **not** yet download or parse Playwright HTML/JSON reports. Exact report parity requires adding a JSON reporter/artifact ingestion endpoint and mapping the resulting test-level statistics into the dashboard. See `examples/report-contract.json` for a suggested contract.

## Important integration notes
- The Test cases page is a starter sample catalog. It is not automatically discovered from your repository.
- Selected checkboxes are currently a UI preview; the dispatched workflow uses the tag field and project. To dispatch individual selected IDs, add a `testIds` workflow input and implement a stable mapping to Playwright test titles/grep patterns.
- GitHub's workflow dispatch endpoint returns 204 when accepted. The dashboard refreshes workflow runs after dispatch.
- The local API uses GitHub REST API and Node's built-in `fetch` (Node 20+).
- This is a development scaffold, not a production-ready multi-user service. Add auth, CSRF protections, rate limiting, HTTPS, encrypted credentials, audit logs, and repository allowlisting before deployment.

## Dependencies
Runtime: react, react-dom, express, cors, dotenv, recharts, lucide-react.
Development: vite, @vitejs/plugin-react, concurrently.
