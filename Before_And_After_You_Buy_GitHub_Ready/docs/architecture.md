# How I connected the pieces

I did not want to start another unrelated website for Project 2. Before You Buy already helped with the decision to spend money. I wanted After You Buy to keep a record of what happened next.

## Two parts of one idea

Before You Buy gets current deals from CheapShark. The browser stores the saved games and budget plan. Those parts belong to Project 1.

After You Buy uses a different kind of data. It stores a player's own purchase notes. The browser sends JSON to Express. Express uses Mongoose to check the fields and save the record. With my Atlas connection enabled, MongoDB stores the information between visits.

```mermaid
flowchart TD
    Player[Player] --> Before[Before You Buy]
    Player --> After[After You Buy]
    Before --> CheapShark[CheapShark API]
    Before --> Browser[Browser local storage]
    Before <-->|Site links| After
    After --> API[Express API]
    API --> Model[Mongoose purchase model]
    Model --> Database[(MongoDB Atlas)]
```

The form starts with one required field, the game title. I can add the price, currency, and my reason for buying it. Later I can edit the same entry with my play status, rating, and reflection. That is why I chose a database instead of keeping everything only on the page.

## Data I chose to keep

The purchase model includes `gameTitle`, `amountMinor`, `currency`, `purchaseReason`, and `expectation`. It also keeps `playStatus`, `ratingStars`, `worthIt`, `reflection`, and `isRetrospective`. MongoDB gives each entry an ID. Mongoose adds timestamps for new Atlas records.

The amount is stored as an integer in the smallest unit of the original currency. For CAD 19.99, the database stores 1999. For JPY 1200, it stores 1200. This avoids some decimal rounding problems. It does not convert between currencies.

## The API

```text
GET     /api/purchases
POST    /api/purchases
PUT     /api/purchases/:id
DELETE  /api/purchases/:id
GET     /api/health
```

The browser calls these routes with `fetch`. I tested the four purchase routes in Bruno before using them in the finished page. The GET route currently returns up to 50 records.

## One important limit

The current API does not know which record belongs to which person. I kept it as a local classroom prototype for that reason. An online version would need authentication and checks on every record before it could support private journals.
