# Architecture Diagram

This diagram summarizes the two APIs that are currently implemented. It is
not a claim that the three proposed applications already exist; their target
infrastructure is described in
[the five-application proposal](../../../../../docs/five-applications-two-server-architecture.md).

## Application Architecture

<!-- mermaid-checked: no \n, no em-dash/en-dash, no {} in labels, subgraphs are id["label"], arrows are -->|"label"|, all subgraphs closed by end, ids unique -->
```mermaid
flowchart TD
    subgraph AClients["Client layer"]
        AUser["API clients"]
    end
    subgraph AEdge["Public entry layer"]
        ANginx["Nginx reverse proxy"]
    end
    subgraph AApps["Application layer - Node and Express"]
        AStudent["Student API"]
        ATask["Task API"]
    end
    subgraph AData["Data layer - Mongoose and MongoDB"]
        AStudentDB[("Student database volume")]
        ATaskDB[("Task database volume")]
    end
    subgraph AObserve["Observability layer"]
        AProm["Prometheus"]
        AGrafana["Grafana dashboards"]
        ANode1["Server 1 Node Exporter"]
        ANode2["Server 2 Node Exporter"]
    end

    AUser -->|"HTTP API requests"| ANginx
    ANginx -->|"students path"| AStudent
    ANginx -->|"tasks path over private VPC"| ATask
    AStudent -->|"Mongoose queries"| AStudentDB
    ATask -->|"Mongoose queries"| ATaskDB
    AProm -->|"scrapes API metrics"| AStudent
    AProm -->|"scrapes API metrics"| ATask
    AProm -->|"scrapes host metrics"| ANode1
    AProm -->|"scrapes host metrics"| ANode2
    AGrafana -->|"queries metrics"| AProm
```

### Technology Stack Summary

| Layer | Technology | Version | Purpose |
| --- | --- | --- | --- |
| Runtime | Node.js Alpine image | 24 | Run each JavaScript API in its own container |
| HTTP application | Express | `^4.21.2` | Health and CRUD endpoints |
| Data access | Mongoose | `^9.13.7` | MongoDB models and database operations |
| Database | MongoDB container | 8.0 | Separate persistent data for each existing API |
| Edge | Nginx Alpine image | Alpine tag | Public path routing on Server 1 |
| Metrics | Prometheus client | `^0.16.1` | HTTP request metrics from both APIs |
| Monitoring | Prometheus and Grafana | 3.17.0 and 13.4.1 | Private metrics collection and dashboards |
| Host monitoring | Node Exporter | 1.13.1 | Private EC2 host metrics |
| Packaging | Docker Compose | Compose v2 plugin | Manage a separate service project on each host |

### Data Storage & External Services

The Student and Task APIs use separate MongoDB containers and persistent
volumes. API containers access their own databases over private Docker
networks; MongoDB ports are not published. Prometheus scrapes API and host
metrics, and Grafana queries Prometheus over a private monitoring network.
The application code has no required third-party API integration.

### Key Architectural Decisions

- Two independent Compose projects place Student and Task services on
  separate EC2 hosts; Server 1 Nginx routes Task traffic over private VPC
  networking.
- Each API owns its database service and named data volume, limiting
  application-level database exposure and allowing independent deployment.
- Health checks, bounded Prometheus metrics, and non-root API containers
  support basic operations and observability.

## Component Relationships

<!-- mermaid-checked: no \n, no em-dash/en-dash, no {} in labels, subgraphs are id["label"], arrows are -->|"label"|, all subgraphs closed by end, ids unique -->
```mermaid
flowchart LR
    subgraph CHttp["HTTP application"]
        CExpress["Express app"]
        CStudentRoutes["Student CRUD routes"]
        CTaskRoutes["Task CRUD routes"]
        CHealth["Health endpoints"]
    end
    subgraph CCross["Cross cutting components"]
        CMetrics["Request metrics middleware"]
        CErrors["Async and error middleware"]
    end
    subgraph CModels["Models and persistence"]
        CStudentModel["Student Mongoose model"]
        CTaskModel["Task Mongoose model"]
        CStudentMongo[("Student MongoDB")]
        CTaskMongo[("Task MongoDB")]
    end

    CExpress -->|"mounts"| CStudentRoutes
    CExpress -->|"mounts"| CTaskRoutes
    CExpress -->|"registers"| CHealth
    CMetrics -.->|"observes requests"| CExpress
    CErrors -.->|"handles route failures"| CStudentRoutes
    CErrors -.->|"handles route failures"| CTaskRoutes
    CStudentRoutes -->|"uses"| CStudentModel
    CTaskRoutes -->|"uses"| CTaskModel
    CStudentModel -->|"queries"| CStudentMongo
    CTaskModel -->|"queries"| CTaskMongo
```

### Component Inventory

| Component | Layer | Type | Responsibility |
| --- | --- | --- | --- |
| Express app | HTTP application | Express application | Registers middleware, health, metrics, and resource routes |
| Student CRUD routes | HTTP application | Express router | Lists, creates, reads, updates, and deletes students |
| Task CRUD routes | HTTP application | Express router | Lists, creates, reads, updates, and deletes tasks |
| Health endpoints | HTTP application | Express endpoint | Reports API and MongoDB connection readiness |
| Request metrics middleware | Cross cutting | Prometheus middleware | Counts requests and observes latency using bounded route labels |
| Async and error middleware | Cross cutting | Express middleware | Forwards async route failures and formats consistent error responses |
| Student Mongoose model | Data access | Mongoose model | Defines student schema and queries the Student database |
| Task Mongoose model | Data access | Mongoose model | Defines task schema and queries the Task database |
| Student MongoDB | Persistence | MongoDB service | Stores Student API records on a persistent volume |
| Task MongoDB | Persistence | MongoDB service | Stores Task API records on a persistent volume |
