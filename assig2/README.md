# LearnX API (assig2)

The Spring Boot backend for LearnX. Talks to the `learnx-mfe` frontend over
plain REST + JSON.

## Running it

```bash
./mvnw spring-boot:run
```

Starts on `http://localhost:8080`. On first run it seeds one subject (Java
Programming), five topics, six questions and five resources - the same
content the frontend used to keep as mock data. Data is stored in a local H2
file (`./data/learnx.mv.db`), so it survives restarts; delete that file (or
the `data/` folder) to reseed from scratch.

Check it's up: `http://localhost:8080/api/health`

## Endpoints

```
GET    /api/subjects            POST   /api/subjects
GET    /api/subjects/{id}       PUT    /api/subjects/{id}      DELETE /api/subjects/{id}

GET    /api/topics                       (optional ?subjectId=)
GET    /api/topics/{id}         POST/PUT/DELETE as above

GET    /api/questions                    (optional ?topicId=)
GET    /api/questions/{id}      POST/PUT/DELETE as above

GET    /api/resources                    (optional ?topicId=)
GET    /api/resources/{id}      POST/PUT/DELETE as above

GET    /api/quiz-attempts       POST   /api/quiz-attempts
```

## Switching from H2 to MySQL

1. In `pom.xml`, uncomment the `mysql-connector-j` dependency.
2. In `application.properties`, comment out the H2 block and uncomment the
   MySQL block, filling in your own username/password.

Nothing else changes - the code talks to `DataSource` through Spring Data
JPA either way.

## What's still mocked

Authentication uses Spring Security sessions. Public registration always
creates a STUDENT account. The initializer creates `admin` / `Admin@123` and
`student` / `Student@123` demo accounts; set `LEARNX_ADMIN_USERNAME` and
`LEARNX_ADMIN_PASSWORD` to override the admin credentials. The initializer is
idempotent and never exposes an admin-registration endpoint. Passwords are
stored as BCrypt hashes. Existing file-backed H2 databases migrate legacy
email identities to usernames on startup; delete `data/learnx.mv.db` only when
a completely clean development database is desired.

## CORS

`config/CorsConfig.java` allows requests from `http://localhost:5000-5002`
(the frontend's host/admin/student dev ports), configured via
`app.cors.allowed-origins` in `application.properties`.
