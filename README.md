# Zag24 API (Node.js, Express, MongoDB)

1. Create a MongoDB Atlas cluster (payment verification uses transactions, so a standalone local MongoDB will not work).
2. Copy `.env.example` to `.env` and fill it in.
3. `npm install`, then `npm run dev` locally or `npm start` on your host (set the variables there).
4. Health check: `GET /health`.

The admin account is created on first start from ADMIN_EMAIL and ADMIN_PASSWORD. Log in on the normal login page.
