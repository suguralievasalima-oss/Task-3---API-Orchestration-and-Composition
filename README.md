# Practice 3 — API Orchestration and Composition

All public orchestration tests pass successfully.

## Project Overview

This project demonstrates an **API orchestration pattern** implemented with **Node.js and Express**.
The orchestrator coordinates several independent microservices in order to process a **checkout workflow**.

The goal of the project is to simulate a **distributed system** where multiple services must work together while maintaining consistency through **compensation logic (Saga pattern)**.

The orchestrator communicates with the following mock services:

* Payment Service
* Inventory Service
* Shipping Service
* Notification Service

Each service represents an independent microservice with its own API.

---

# System Architecture

The system follows an **Orchestration Architecture Pattern**.

```
Client
  |
  v
Orchestrator API
  |
  ├── Payment Service
  ├── Inventory Service
  ├── Shipping Service
  └── Notification Service
```

The orchestrator is responsible for controlling the workflow and ensuring that the steps are executed in the correct order.

---

# Project Structure

```
mock-services/
    inventory/
    payment/
    shipping/
    notification/

orchestrator/
    data/
        idempotency/
        traces/
    server.js

test/
    orchestration.public.test.js

docker-compose.yml
README.md
```

### mock-services

Contains the mock microservices used in the orchestration flow.

Each service simulates real microservice behavior including:

* success responses
* failure responses
* delays
* logging

### orchestrator

Contains the main orchestration logic that coordinates the services.

Key file:

```
orchestrator/server.js
```

### data

Stores runtime data such as:

* idempotency responses
* trace files for each request

### test

Contains automated tests validating orchestration behavior.

---

# Checkout Workflow

The checkout process follows these steps:

1. Payment Authorization
2. Inventory Reservation
3. Shipping Creation
4. Payment Capture
5. Notification Sending

Workflow diagram:

```
Payment authorize
        ↓
Inventory reserve
        ↓
Shipping create
        ↓
Payment capture
        ↓
Notification send
        ↓
Order completed
```

If all steps succeed, the order status becomes:

```
status: completed
```

---

# Saga Pattern and Compensation

Because this is a distributed system, failures may occur during the workflow.

To maintain consistency the orchestrator implements **Saga compensation logic**.

Example failure scenario:

```
Payment authorize
        ↓
Inventory reserve
        ↓
Shipping create ❌ FAIL
```

Compensation actions are triggered:

```
Inventory release
Payment refund
```

This ensures the system returns to a consistent state.

---

# Idempotency Support

The orchestrator supports **Idempotency Keys**.

Clients send a header:

```
Idempotency-Key: unique-request-key
```

The orchestrator stores the response and guarantees that:

* repeated requests with the same key return the same response
* services are not executed multiple times

If the payload changes but the same key is used, the API returns:

```
HTTP 409
code: idempotency_payload_mismatch
```

---

# Timeout Handling

External services may become slow or unavailable.

To handle this scenario:

* Each service call has a timeout limit
* If a service exceeds the timeout, the orchestrator triggers compensation

Example:

```
Shipping delay
      ↓
Timeout detected
      ↓
Inventory release
Payment refund
      ↓
HTTP 504 timeout
```

---

# Trace Logging

Every checkout request generates a **traceId**.

Trace logs record:

* step name
* execution status
* start time
* end time
* duration

Example trace entry:

```
{
  "step": "payment_authorize",
  "status": "success",
  "durationMs": 42
}
```

Trace files are stored in:

```
/data/traces/
```

These logs help track the entire orchestration process.

---

# Data Persistence

Two types of data are stored during execution.

### Idempotency Storage

```
/data/idempotency/
```

Stores responses associated with idempotency keys.

### Trace Storage

```
/data/traces/
```

Stores trace information for each orchestration request.

---

# Running the Project

Install dependencies:

```
npm install
```

Start the system using Docker:

```
docker compose build
docker compose up
```

Run the tests:

```
cd test
npx jest orchestration.public.test.js --runInBand --forceExit
```

---

# Key Technologies

The project uses the following technologies:

* Node.js
* Express.js
* Axios
* Docker
* Jest (testing framework)

---

# Improvements and Fixes

During development several issues were identified and fixed in the orchestrator implementation.

### Correct Service Endpoints

Initial implementation used incorrect service paths.

Updated endpoints:

```
/payment/authorize
/payment/refund
/inventory/reserve
/inventory/release
/shipping/create
```

This ensured correct communication with the mock services.

---

### Order ID Propagation

Some services require an `orderId` field in the request payload.

The orchestrator now generates or forwards `orderId` for every step.

This prevents validation errors in downstream services.

---

### Compensation Workflow

The compensation flow was updated to correctly follow Saga logic.

Example:

```
Shipping failure
      ↓
Inventory release
      ↓
Payment refund
```

This guarantees data consistency across services.

---

### Timeout Error Handling

Timeout scenarios now correctly return:

```
HTTP 504
code: timeout
```

This matches the expected API contract.

---

### Trace Schema Fix

Trace files now always include required fields:

```
orderId
status
trace
```

This ensures compatibility with the test schema validation.

---

# Conclusion

This project demonstrates how an orchestration service can coordinate multiple microservices in a distributed system.

Key architectural concepts implemented:

* API Orchestration
* Saga pattern with compensation
* Idempotency handling
* Distributed tracing
* Timeout management

The final implementation successfully passes all automated orchestration tests.
