# What I tested

I started with the database before I made the finished interface. That helped me see whether the data really saved and changed as I expected.

I used Bruno to test the API. I checked that GET returned a sample purchase. Then I used POST to save another fictional game. I opened MongoDB Compass to see the new record in the collection.

After that I used PUT to update its play status and reflection. I checked it again through GET and Compass. I used DELETE to remove the same test record. The next GET returned only the original record. Compass showed the same result.

I also tried requests that should fail. A missing JSON body returned 400. A purchase without a game title was rejected. A star rating of 6 was rejected too. I wanted the database to refuse those records instead of saving confusing values.

Once the API worked, I tested the website itself. I added a fictional purchase, refreshed the page, edited it with four stars and a reflection, and deleted it. The changes appeared in the journal. I used Bruno and Compass to check the database afterward.

These were local tests. I have not tested a public version with real users. I still want to test more screen sizes, keyboard navigation, and what happens when a connection fails.

For my final Process Document, I plan to use screenshots of the actual Bruno responses, Compass records, and browser changes. I want those screenshots to show the decisions and problems I worked through, not just a list of passing tests.
