# Documentation

These documents describe the code as it is. What is planned but not built is
marked as such.

| Document                                          | Read it to                                                          |
| ------------------------------------------------- | ------------------------------------------------------------------- |
| [Requirements specification](requirements/srs.md) | See what the system must do, what is done, and which test proves it |
| [Architecture](architecture/overview.md)          | Understand the parts and how a request flows                        |
| [Data model](database/data-model.md)              | Find tables, relations and migrations                               |
| [API reference](api/reference.md)                 | Call the API; every route with its permission                       |
| [Security](security/overview.md)                  | Understand sign-in, sessions, tenant isolation and rate limits      |
| [Roles and permissions](security/rbac.md)         | Look up a permission, a default role or a safety rule               |
| [User manual](user-manual.md)                     | Do a task in the web app                                            |
| [Deployment guide](deployment.md)                 | Install, configure, back up and restore                             |
| [Testing guide](testing.md)                       | Run and write tests                                                 |
| [Decision records](decisions/README.md)           | Learn why it is built this way                                      |
| [Final report outline](final-report-outline.md)   | Prepare the capstone report; needs the team's input                 |

## Keeping it current

Change the documentation in the same pull request as the code:

- a new or changed route: [API reference](api/reference.md)
- a new permission or default role: [Roles and permissions](security/rbac.md)
- a migration: [Data model](database/data-model.md)
- an environment variable: [Deployment guide](deployment.md)
- a screen: [User manual](user-manual.md)
- a finished requirement: its row in the [specification](requirements/srs.md)
- a decision that is hard to reverse: a new [decision record](decisions/README.md)
