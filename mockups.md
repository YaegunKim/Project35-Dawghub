# UI Design Mockups — DawgHub Schedule

Mockups for the Schedule feature of **DawgHub**, a PWA for University of Georgia students (community board, class schedule, campus map, dining menu).

## 1. Splash

![Splash screen](images/01-splash.png)

First screen shown on load. Introduces the app with the DawgHub mark, a one-line tagline, and a short description of what the app does (community boards, class schedule, campus map, dining menus), plus a hint that sign-up is restricted to `@uga.edu` email addresses.

## 2. Non-authenticated view

![Non-authenticated Schedule view](images/02-guest.png)

Shown to a visitor who hasn't signed in yet. Class schedules are private to each student (owner-only data), so there are no public items to browse here — instead this view offers **Log In** / **Sign Up** entry points over a blurred preview of what a filled-in weekly schedule looks like.

## 3. Authenticated (project) view

![Authenticated Schedule view](images/03-authenticated.png)

The signed-in student's weekly class schedule: a Mon–Fri grid with color-coded class blocks, a **Log Out** action, a detail card with **edit**/**delete** controls for the selected class, and a floating **+** button to add a new class.

## 4. Add / edit item form

![Add class form](images/04-add-class-form.png)

Form for an authenticated user to add or edit a class ("subject item"): course code, section, location, meeting days (M–F toggles), start/end time, and a color picker for the schedule block — with a **Delete Class** action available when editing an existing entry.
