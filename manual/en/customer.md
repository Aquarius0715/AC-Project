# Customer / Client

[Getting started](README.md)

On your first visit, check your organization in the sidebar and open **Overview**. Use the availability summary and unit cards to identify the AC and the latest connection and power information. If you are the customer owner, also check the properties and users assigned to your organization.

![Customer overview with the unit list and operating conditions](../assets/en-customer-overview.png)

*Customer overview with the unit list and operating conditions*

## Find a unit and check its status

1. Open **Units & locations**. Select a property and room or search for the AC by name. For example, look for `Bedroom AC` in the local sample data.
2. Open the unit. Check connection, power, and the time of the last reading. Offline or unknown power means the current state is unknown. Open **Alerts** to look for unresolved items for the same unit.
3. If the AC is missing, clear the search and check the property or room. Ask your customer owner or HQ whether the unit is registered for your organization. Controls depend on the unit’s capabilities and permissions, online status and any restrictions.

## Request service and track the visit

1. Open **Maintenance** → **My requests** → **New maintenance request**. Select a registered **Unit** and a **Type**, such as **Repair**.
2. Enter **Symptoms (10–2000 characters)**, for example “Water drips from the indoor unit after ten minutes.” Under **Your 3 preferred times**, choose three distinct slots from tomorrow onward of one to four hours, for example on three weekdays from 09:00 to 11:00. If helpful, enter **Contact window (optional)** as `Weekdays 09:00-18:00`. Use times only, without a phone number or email address.
3. Select **Submit request**. The request opens with an ID and **Requested** status. HQ reviews the times and arranges an internal technician or offers the work to a partner. Save the ID for follow-up.
4. If HQ proposes a time outside your options, open the request and use **Accept this time** to agree, or decline with a reason and new options. Check **Scheduled** and the confirmed visit time after booking. The technician’s name appears once they accept their assignment.
5. After the reviewer accepts the report, open the **Completed** request to see its published report. Choose **Confirm & rate**, select one to five stars and optionally add a comment, then choose **Confirm & submit**. The saved stars appear on the request. If the problem persists, choose **Report a problem**, enter the details and send the report. HQ reviews the follow-up.

![New maintenance request form with the unit, symptoms and three preferred times](../assets/en-customer-maintenance-form.png)

*New maintenance request form with the unit, symptoms and three preferred times*

![Completed maintenance request with the rating and the work history](../assets/en-customer-completed-rating.png)

*English screen. The completed request after the customer has rated it.*

## Check a contract, invoice or inquiry

1. Open **Contracts & payments**, choose an active contract and open an invoice under **Invoices for this contract**. Use **All**, **Unpaid**, **Overdue**, **Processing** or **Paid** to find it. If there is no contract, ask HQ whether it has been set up.
2. Check the invoice amount, due date and payment status. Use **Inquiries** for a question about the invoice. Under **Your message**, enter a message, for example “Please explain the August maintenance charge,” and choose **Send inquiry**.
3. Confirm **Inquiry sent to HQ** and the new message in the list. HQ responds from **Billing**. For payments, use the provider offered on your invoice and check the invoice for **Paid** after confirmation. If the screen is marked as a demo, choose **Credit card (demo)** → **Continue to payment — Demo**, wait for processing, and choose **Confirm receipt**. The invoice shows **Paid**. This exercise uses simulated funds. If your environment uses Stripe, the invoice updates after the provider confirms receipt.

## Request an installation or find other tools

1. As a customer owner, open **Installations** → **New request**. Select **Property** and optionally **Space (optional)**. Under **What to install**, for **New air conditioners**, enter **Number of units (1–10)**, for example `2`, and select **Install an IoT device with each unit** if needed. Select a **Model** if known and choose three preferred slots. In **Note (optional)**, you can add a note, for example “Please check the meeting room first.” For **An IoT device on existing air conditioners**, select the existing units instead.
2. Choose **Send request**. The row shows **Submitted** and its ID. HQ decides next. If HQ approves, check the linked jobs and scheduling. If HQ declines, the row shows **Declined** with the reason. Check that you are signed in as the owner if the menu is missing.

| Menu | What to look for |
|---|---|
| **Automations & schedules** | Review enabled rules and their targets. A test simulates the trigger. A saved rule runs on its configured time or event if the unit and policy allow it. |
| **Energy & cost** | Select a period and ACs to compare measured kWh, coverage, estimated costs, and available reports. |
| **Air quality** | Select a room and period. Check which readings were measured before interpreting the charts. |
| **Alerts** | Open an alert to read its severity and available readings. Check the unit before deciding whether to request service. |
| **Maintenance** → **Filter care** | See filter-care status and reminders. Use the request path for service you need help with. |
| **Users** | Customer owners can review and manage users in their own organization. If the role is missing or incorrect, contact the owner or HQ. |
