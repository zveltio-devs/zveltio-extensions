# Appointments

A calendar of what is booked with each person or room, never two at once. The staff books in
Studio or in the App; clients can book from your own website.

1. **Services**: what can be booked, how long it takes and its price.
2. **People and rooms**: who, or what, is booked.
3. **Working hours** of each: a line such as Monday to Friday, 09:00 to 17:00. Two lines on the
   same days make a break. Without a line nothing can be booked with them.
4. **Days off**: a holiday for everybody, or one person's leave.
5. **Settings**: how long before a client is reminded by e-mail, the language of the e-mails and
   the text under them. Sending e-mail needs the server's mail settings.

**Book** and **Move** refuse a time that is taken, or outside the working hours. Hours are in the
organisation's time zone.

## Bookings from a website

1. In **Settings**, turn on **Take bookings from the website**. Until then the addresses below
   answer 404.
2. On an engine newer than 3.0.0-beta.155, let a booking link its service and its person. An administrator opens **Collections**,
   `appointments`, the **Schema** tab, and presses **Links to records the writer cannot see**, then
   **Permit**, on `resource_id` and on `service_id`. Until then what a website asks for is not
   booked. Up to 3.0.0-beta.155 there is no such step.
3. If the website is on another address than Zveltio, add it to `CORS_ORIGINS`.

The website then calls, without a sign-in:

| | |
|---|---|
| `GET /ext/operations/appointments/services` | the services and the people that can be booked, with their ids |
| `GET /ext/operations/appointments/free?resource=<id>&service=<id>&day=2027-01-15` | the times it can start on that day |
| `POST /ext/operations/appointments/book` | asks for a booking |

```json
{ "resource_id": "…", "service_id": "…", "starts_at": "2027-01-15T07:00:00.000Z",
  "client_name": "Ana Pop", "client_email": "ana@example.com", "client_phone": "0700 000 000" }
```

`book` answers 202: the request was received. Within a minute or two the client gets an e-mail that says
it is booked, or why not, and the address in **Tell of online bookings at** hears of each new one.
**From the website** lists the requests. An address may ask five times a day.

Turning it on shows the names of your services and people to anyone. Nobody is told who booked.

## What it does not do

- It takes no payment and makes no invoice.
- A client cannot cancel or move by themselves, and is not written to when you do it.
- It is not linked to Google Calendar, Outlook or to **Leave**: a person's leave is entered in **Days off**.
