<div align="center">

# 🛠️ Qareeb — قريب

### Nearby Home Services Platform

**Connecting customers with nearby verified artisans.**

[![Expo SDK](https://img.shields.io/badge/Expo_SDK-58-000020?logo=expo)](https://expo.dev)
[![React Native](https://img.shields.io/badge/React_Native-0.88-61DAFB?logo=react)](https://reactnative.dev)
[![Next.js](https://img.shields.io/badge/Next.js-15-000000?logo=nextdotjs)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript)](https://www.typescriptlang.org)
[![Firebase](https://img.shields.io/badge/Firebase-Firestore_·_Functions-FFCA28?logo=firebase)](https://firebase.google.com)

**English** | [العربية](README.ar.md)

</div>

---

## 📖 Overview

**Qareeb** (Arabic: *قريب*, "nearby") is a home services platform that connects
customers who need a job done at home with verified artisans close to them. It is
made of three parts that share one Firebase backend:

- a **mobile app** (Android, iOS and web) with two roles, **customer** and **artisan**,
  in Arabic and English;
- an **admin dashboard** (web) for the team, published at https://qareeb-b9a54.web.app;
- **Cloud Functions** that dispatch requests, send notifications and keep the data
  consistent.

The life of a request:

```
Customer posts a request (description, photos, location)
   →  verified artisans nearby are notified; the search radius grows over time
   →  artisans send offers (price, arrival time, message)
   →  the customer compares them and accepts one
   →  artisan: on the way → working → completed   (chat throughout)
   →  both sides rate each other  ·  the chat stays open 5 days (work warranty)
```

### Service categories

Plumbing · Electrical · Carpentry · Air Conditioning · Painting · Cleaning ·
Home Repair · Appliance Repair · Gardening · Satellite · Moving

---

## ✨ Features

### Customers
- Sign up with a mobile number confirmed by an **SMS code**; sign in with the number
  and a password; reset a forgotten password by SMS.
- **Post a request**: service, title, description, up to 4 photos (gallery or
  camera) and the location (from the phone's GPS, with the address).
- **Dispatch**: only admin-verified artisans in the category receive the request,
  starting within 2 km and widening by 2 km every 2 minutes up to 12 km. A request
  with no accepted offer after 30 minutes is closed and the customer is told.
  A customer can have up to 10 open requests (changeable from the dashboard).
- **Offers**: price, estimated arrival and a message. Featured artisans are listed
  first, then the newest; the cheapest is marked **Best value**, and an artisan the
  customer worked with before is marked too. Accept one, or decline it with a reason.
- **Follow the job**: accepted → on the way → working → completed. A job left
  48 hours since its last change is completed automatically.
- **Cancel** before the work starts, with a reason. If the artisan cancels, the
  request can be posted again to the other artisans.
- **Encrypted chat** with the hired artisan: text, photos (up to 10 at once, from
  the gallery or the camera), replies, and "delete for everyone". It stays open
  during the job and for **5 days after it is completed** (the work's warranty),
  then becomes read-only. Phone numbers, links, e-mails and social accounts are
  not sent; after a third attempt in one chat the team gets a complaint about it.
- **Mandatory rating** after every completed job (stars, quick tags and a comment),
  for both sides.
- Artisan profiles with rating, reviews, services and a gallery of past work;
  a list of artisans the customer worked with before.
- **Complaints** about an artisan or a general problem, **suggestions** for new
  services, and a **support chat** with the team.
- Push notifications and an in-app notification list.
- Arabic (right-to-left) and English, light / dark / system theme.
- Account settings: edit profile and photo, change password, delete the account.

### Artisans
- **Identity verification**: an ID photo and a personal photo (certificates
  optional), approved or rejected with a reason from the dashboard.
- Services (categories), working days and hours, an **available** switch, a bio and
  a gallery of past work.
- **Nearby requests** with their distance; send offers and edit the price until the
  job is done; see the customer's rating before quoting.
- **One job at a time**: while hired for a job in progress, an artisan gets no new
  requests, sends no offers and can't be hired again.
- Directions to the job's location (opens the maps app).
- **Income** screen and job history.
- **Subscription plans**: a one-time 7-day free trial, then paid plans and special
  offers set from the dashboard; reminders before a plan ends. Checkout is a
  **payment simulator** (no real charge is made).
- **Featured artisan badge** ("حرفي مميز"): at least 10 completed jobs and a rating
  above 4. Featured artisans get a **gold frame** around their photo, their offers
  are shown first, and new requests reach them one step (2 minutes) earlier.
  Keeping it: in the last 14 days, at least 4 completed jobs, the rating still above
  4 and no more than 2 jobs called off after being hired; otherwise a warning, and
  the badge is removed 7 days later (it comes back when the conditions are met).
  A home-screen card shows the progress. All numbers can be changed from the
  dashboard.

### Admin dashboard
- **Overview** of the platform and recent activity, and **analytics** charts.
- **Users**: search, suspend (with a reason; the user is notified and can still
  reach support) and reactivate, verify artisans; featured artisans are marked.
- **Artisans**: the verification queue with the submitted documents.
- **Requests**, **complaints** (status and team notes), **suggestions**.
- **Categories**: rename or hide a service.
- **Subscriptions**: plan prices, special offers, and the artisans' subscriptions.
- **Broadcasts**: a notification to everyone, customers or artisans.
- **Support chat** with users.
- **Settings**: support contacts shown in the app, open-request limit, SMS code at
  sign-up, and the featured badge numbers.
- Arabic and English, light and dark.

### Server (Cloud Functions)
| Function | What it does |
|---|---|
| `onRequestCreated`, `dispatchTick` | Send a new request to nearby artisans; every minute widen the radius, close requests nobody took, and run the hourly checks (featured badge, plan reminders) |
| `onRequestUpdated` | Notify each step of a job; one job at a time; count the featured badge |
| `onOfferCreated`, `onOfferUpdated` | Tell the customer about a new offer and the artisan about a declined one |
| `onArtisanProfileUpdated` | A service added: offer the artisan the open requests in it |
| `onMessageCreated` | Notify the other side of a chat message |
| `onReviewCreated` | Recount the artisan's rating for the featured badge |
| `reportContactSharingAttempts` | A third blocked phone number / link in a chat becomes a complaint |
| `checkAccount`, `resetPasswordWithPhone` | Password reset by SMS |
| `adminManageUser` | The dashboard's user actions (admins only) |
| `deleteMyAccount`, `onAuthUserDeleted` | Account deletion (the account is kept, marked deleted) |
| `onBroadcastCreated` | Deliver a broadcast to its audience |
| `onSupportMessageCreated` | Tell the user the team answered |
| `onVerificationUpdated` | Tell the artisan their verification was approved or rejected |

### Security
- Firestore and Storage **security rules**: each user reads and writes only what
  belongs to them; the steps of a request, offers, ratings and the featured badge
  can't be faked from the app.
- Chat messages are stored **encrypted** (a key per conversation, readable only by
  its two parties).
- Tests for the Cloud Functions and the security rules, run on the Firebase
  emulators.

---

## 🏗️ Project Structure

| Folder | Stack | Purpose |
|---|---|---|
| [`mobile/`](./mobile) | Expo SDK 58 · React Native 0.88 · Expo Router · NativeWind | Customer **and** artisan app (role-based) |
| [`admin/`](./admin) | Next.js 15 · Tailwind CSS · HeroUI · TanStack Table · Recharts | Admin dashboard |
| [`firebase/`](./firebase) | Cloud Functions · Firestore · Storage · Auth | Backend: functions, security rules, indexes, tests, admin scripts |
| [`scripts/`](./scripts) | cmd / bash | Shared steps for the one-click scripts (update, install) |

---

## 🚀 Getting Started

**One-click scripts** (Windows `.cmd`, Mac `.command`) in the project folder. Each
one first gets the latest version from GitHub and installs the libraries when they
changed:

| Script | What it does |
|---|---|
| `start-app` | Runs the mobile app with Expo (open it with Expo Go on the phone) |
| `start-app-tunnel` | Same, through a tunnel, when the phone and the computer are on different networks |
| `start-admin` | Runs the admin dashboard at http://localhost:3000 |
| `build-apk` | Builds an Android APK with EAS |
| `deploy-firebase` | Publishes the Cloud Functions, security rules and indexes |
| `deploy-admin` | Publishes the admin dashboard to Firebase Hosting |
| `backup-setup` | Turns on daily and weekly database backups |
| `firebase-account` | Signs the Firebase tool on this computer in with the project's account |

**By hand** (Node.js 22 and Git):

```bash
# Mobile app
cd mobile && npm install && npx expo start

# Admin dashboard
cd admin && npm install && npm run dev        # http://localhost:3000

# Cloud Functions and security rules tests (Firebase emulators)
cd firebase
(cd functions && npm install) && (cd rules-test && npm install)
npx firebase-tools emulators:exec --only auth,firestore "cd functions && npm test"
npx firebase-tools emulators:exec --only firestore "cd rules-test && npm test"
```

Both apps use the team's Firebase project by default. `EXPO_PUBLIC_USE_MOCK=true`
(mobile) or `NEXT_PUBLIC_USE_MOCK=true` (admin) runs them on local demo data instead.

---

## 🧱 Tech Stack

**Mobile:** React Native 0.88 · Expo SDK 58 · TypeScript · Expo Router · NativeWind ·
TanStack Query · Zustand · React Hook Form · Zod · Reanimated · Expo Location ·
Expo Notifications · Expo Image Picker · TweetNaCl (chat encryption)

**Web (admin):** Next.js 15 · TypeScript · Tailwind CSS · HeroUI · Framer Motion ·
TanStack Table · TanStack Query · Recharts

**Backend:** Firebase Authentication (phone SMS + password) · Cloud Firestore ·
Cloud Storage · Cloud Functions (Node.js 22) · Firebase Hosting ·
Expo push notifications

---

## 📄 License

Graduation project — © 2026 Qareeb. All rights reserved.
