# Vertex AI Studio Frontend App with Node.js Backend

This repository contains a frontend and a Node.js backend, designed to run together.
The backend acts as a proxy, handling Google Cloud API calls.

This project is intended for demonstration and prototyping purposes only.
It is not intended for use in a production environment.

## Prerequisites

To run this application locally, you need:

*   **[Google Cloud SDK / gcloud CLI](https://cloud.google.com/sdk/docs/install)**: Follow the instructions to install the SDK.

*   **gcloud Initialization**:
    *   Initialize the gcloud CLI:
        ```bash
        gcloud init
        ```
    *   Authenticate for Application Default Credentials (needed to call Google Cloud APIs):
        ```bash
        gcloud auth application-default login
        ```

*   **Node.js and npm**: Ensure you have Node.js and its package manager, `npm`, installed on your machine.

## Project Structure

The project is organized into two main directories:

*   `frontend/`: Contains the Frontend application code.
*   `backend/`: Contains the Node.js/Express server code to proxy Google Cloud API calls.

## Backend Environment Variables

The `backend/.env.local` file is automatically generated when you download this application.
It contains essential Google Cloud environment variables pre-configured based on your project settings at the time of download.

The variables set in `backend/.env.local` are:
*   `API_BACKEND_PORT`: The port the backend API server listens on (e.g., `5000`).
*   `API_PAYLOAD_MAX_SIZE`: The maximum size of the request payload accepted by the backend server (e.g., `5mb`).
*   `GOOGLE_CLOUD_LOCATION`: The Google Cloud region associated with your project.
*   `GOOGLE_CLOUD_PROJECT`: Your Google Cloud Project ID.

**Note:** These variables are automatically populated during the download process.
You can modify the values in `backend/.env.local` if you need to change them.

## Installation and Running the App

To install dependencies and run your Google Cloud Vertex AI Studio App locally, execute the following command:

```bash
npm install && npm run dev
```

## Deploying to Google Cloud Run (Recommended)

Cloud Run runs both the compiled frontend and the Express Vertex AI proxy in a single container, scales to zero when idle, and uses native Google Cloud IAM (no exported JSON keys or API keys).

1. **Ensure Vertex AI and Cloud Run APIs are enabled** in your GCP project:
   ```bash
   gcloud services enable aiplatform.googleapis.com run.googleapis.com cloudbuild.googleapis.com
   ```

2. **Deploy directly from source** (replace `<PROJECT_ID>`, `<INVITE_CODE>`, and `<RANDOM_HEADER>`):
   ```bash
   gcloud run deploy mtg-commander-architect \
     --source . \
     --region us-central1 \
     --allow-unauthenticated \
     --max-instances 1 \
     --min-instances 0 \
     --memory 512Mi \
     --set-env-vars "NODE_ENV=production,GOOGLE_CLOUD_PROJECT=<PROJECT_ID>,GOOGLE_CLOUD_LOCATION=global,PROXY_HEADER=flgLX4Qco7_1BjNgEQqlVEBiWHOt8jVa,INVITE_ACCESS_CODE=<INVITE_CODE>,AI_MAX_PER_MIN=3,AI_MAX_PER_DAY=10,AI_GLOBAL_DAILY_LIMIT=60,AI_GLOBAL_DAILY_TOKENS=150000"
   ```
   *(Make sure the Cloud Run service account has the **Vertex AI User** (`roles/aiplatform.user`) IAM role.)*
