# Web app

The Next.js web app of Unified-CS. Set it up as described in the
[main README](../../README.md#getting-started).

It needs the address of the API in `API_URL`, for example in `.env.local`:

```bash
API_URL=http://localhost:4000/api/v1
```

| Folder       | Content                                                         |
| ------------ | --------------------------------------------------------------- |
| `app`        | Pages, and the route handlers under `app/api` that call the API |
| `components` | Shared components                                               |
| `lib`        | API client, permissions, formatting                             |
| `test`       | Component tests                                                 |

See the [user manual](../../docs/user-manual.md) and the
[architecture](../../docs/architecture/overview.md).
