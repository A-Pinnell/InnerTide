## InnerTide

# Project Description
As technology becomes more accessible, mental wellness apps and chatbots are increasingly common. However, some users hesitate to use them because of their clinical design or lack of motivation to return. Inner Tide takes a more engaging, game-like approach inspired by digital pets. Users complete daily, weekly, and monthly wellness tasks to earn currency, which they can use to build and personalize a digital aquarium with fish, decorations, and backdrops. The app also encourages journaling and offers quizzes on various mental and physical health topics, creating a more personal and lasting connection with the user.

# Team Members
Alyssa Pinnell
Emma Sauve
Matthew Johnston

# Current Implementation
This current version contains the following functionality:
- Accounts: Register and login forms, “Remember me,” and password recovery links.
- Task menu: Daily, weekly, and monthly task tabs; task completion; priority-task styling; coin rewards; a coin balance; profile details; and a scroll-able task list.
- Elements panel: An aquarium status display and actions for regenerating tasks and viewing task-generation stats. The Aquarium List button is disabled in the page markup.
- Aquarium: Fish and object shop/inventory panels, server-backed purchases, and fish drag-and-drop between inventory and the aquarium.
- Aquarium editor and controls: Editor toolbar with layer switching, an inventory panel, Hide mode, and navigation back to the task menu.
- Quiz: A quiz menu with progress indicators, help, and transitions; the quiz screen has three prompts, five answer choices, previous/next/skip controls, and a fish that marks the selected answer.
- Settings and presentation: Default/advanced graphics options and music/effects volume sliders that save preferences locally.
- Help and credits: Help buttons and a credits panel.
Music and Sound Effects are also included

# Known Limitations
- No journalling functionality yet
- No additional quizzes for further task data curation
- No editor/Grid based layout
- No fish information/facts
- No 'Objects' implementation

# Technologies Used
- Programming languages: C#, CSS, JavaScript
- Framework: ASP.NET
- Database: Microsoft SQL Server

# Prerequisites
- Computer
- Internet Connection
- Visual Studio (for project code viewing)

# Installation
Inner Tide can be downloaded either by downloading the entire Github project and opening/running it through Visual Studio, or downloaded the packaged .exe in the release tab

# Running the Application
Account registration sends a four-digit email verification code before creating the account. Configure `EmailSettings:SmtpServer`, `EmailSettings:Port`, `EmailSettings:SenderName`, `EmailSettings:SenderEmail`, `EmailSettings:Username`, and `EmailSettings:Password` using .NET User Secrets for local development and environment variables for deployment. Environment variable names use double underscores (for example, `EmailSettings__Password`). Keep SMTP credentials out of tracked files. The sender address must be authorized by your email provider.

In Development only, SMTP certificate revocation lookups are disabled to support networks that cannot reach the certificate authority's revocation service; certificate chain and hostname validation remain enabled. Other environments keep revocation checking enabled.

Verification codes expire after 10 minutes and allow five attempts; registration and email-change codes can be resent every 30 seconds. Pending registration, email-change, and password-reset verification state is held in the app's in-memory cache, so a restart clears active verifications. No database migration is required.

Email address changes from account settings are saved only after a verification code sent to the new address is confirmed.
Authenticated users can also change their password from account settings after confirming their current password.
Password recovery requires verifying a code sent to the account email before a reset can be completed.

New users must complete the setup quiz before accessing other pages. Unfinished users are returned to the welcome flow, and setup quiz endpoints are restricted to setup questions.

# Running the Tests
In the Project Solution, right click the 

# Project Structure

# Architecture

# Requirements and Testing

# Development Status

# Repository
<p> - <a href="https://github.com/A-Pinnell/InnerTide"> To Main Repository </a> </p>
<p> - <a href="https://github.com/johnstonMatthew/Inner-Tide-API"> To Repository Storing API Code </a> </p>
<p> - <a href="https://github.com/johnstonMatthew/InnerTideFishSprites"> To Repository Storing Fish Sprites </a> </p>
<p> - <a href="https://github.com/johnstonMatthew/InnerTideItemSprites"> To Repository Storing Item Sprites </a> </p>
