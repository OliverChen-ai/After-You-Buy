[README.md](https://github.com/user-attachments/files/35614957/README.md)
# Before You Buy and After You Buy

I built these two websites around a question I kept coming back to. A good price can help me decide what to buy. But what happens after I buy it?

I started with **Before You Buy**. I wanted one place to search for PC games, compare deals across stores, and plan what I could afford. I used CheapShark for the price data. I liked having a clearer picture before paying, but I felt that the story stopped too early.

Then I made **After You Buy**. A game can look like a great deal and still turn out to be something I rarely play. I wanted to keep the other side of that decision. I can record why I bought a game and what I expected. After I spend time with it, I can come back and write how it actually felt. I do not have to decide whether it was worth it on the day I buy it.

Both pages share the same cozy arcade style. I kept the cat, the green colours, and the game inspired details. The second page has its own night scene and a journal theme. I wanted them to feel connected without looking exactly the same.

![A quiet evening with a cat, an arcade game and an open journal](Before_And_After_You_Buy_GitHub_Ready/public/after-you-buy/after-hero-selected.webp)

## Open the project

I made the project with Node.js, Express, MongoDB Atlas, and plain HTML, CSS, and JavaScript. You will need Node.js installed to run it.

Open this folder in VS Code. Then open the terminal and run:

```bash
npm install
npm start
```

The two pages are here:

**Before You Buy:** `http://localhost:3000/`

**After You Buy:** `http://localhost:3000/after-you-buy/`

You can also press F5 in VS Code to start the server. Stop any older server using port 3000 first.

The site opens with local sample data if you have not connected a database. This lets you try the interface without an Atlas account.

## Connect MongoDB Atlas

I used a MongoDB Atlas database for the main project. To use your own database, copy `.env.example` into a new file called `.env`. Put your own connection string in that new file. Never put a real password in `.env.example`.

If your password has special characters, encode them for the connection URL. Save `.env` in the project folder and start the server again.

The server uses the `after_you_buy` database and its `purchases` collection. You can check the current storage mode at `http://localhost:3000/api/health`.

The `.env` file and local data are ignored by Git. They are not included in this repository.

## How it works

Before You Buy uses the CheapShark API to show game deals. It also uses the browser to remember saved games and budget choices.

After You Buy sends requests to my Express API. I use Mongoose to check each purchase record and save it to MongoDB. I can add a game, read the journal, edit the details, or delete a record. I can also save the play status, a rating, a worth it decision, and a reflection.

I kept the amount in the original currency. I did not add exchange rate conversion. I did not want to show a converted price without a reliable rate and date.

If you want to see the data flow or the fields, I wrote more in [the system notes](docs/architecture.md). I also kept [the testing notes](docs/testing.md) and [the use case diagram](docs/use-cases.puml).

## What I would still like to explore

Right now, the two pages are connected through navigation. A saved game in Before You Buy does not automatically become a purchase in After You Buy. I want to keep that distinction. Saving a game does not mean I bought it.

I would also need to add user accounts and private records before real players could use the online journal. The current API has no record ownership checks. For now I run it locally and use fictional data. I have not published a safe online version of the database app yet.

This project was made for DESN31927, System Design: Databases and Dynamic Data, at Sheridan College in Fall 2026.
