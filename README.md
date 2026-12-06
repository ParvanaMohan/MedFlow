# MedFlow AI - Medicine Supply Intelligence Platform

Website Link: https://parvanamohan.github.io/MediFlow/

## Project Overview

MedFlow AI is a web-based medicine supply intelligence platform designed to help healthcare facilities prevent medicine shortages before they happen.

In many healthcare systems, a patient may need an essential medicine that the pharmacy has run out of, while a nearby facility holds the same medicine unused until it expires. The medicine exists, but it is not visible, predicted or allocated efficiently.

MedFlow AI uses digital inventory records, historical consumption data, expiry information and simulated supply chain data to predict shortages, identify surplus stock, and recommend safe stock transfers between facilities. All transfers are proposals for authorized personnel to approve; no physical action is taken.

## Screenshots
![Command Center](Screenshots/one.png)     
![Analysis and Redistribution](Screenshots/two.png)
![Procurement and Insights](Screenshots/three.png)

## Main Features

### 1. Predictive Stock-out Intelligence
Forecasts demand for every facility and medicine, then shows days of cover, the expected stock-out date and the probability of running out before resupply arrives.

### 2. Medicine Expiry Intelligence
Uses a First-Expiry-First-Out (FEFO) simulation to show which units will expire before they can be consumed, with recommended actions to reduce wastage.

### 3. Smart Resource Redistribution
Matches facilities with surplus stock to facilities facing predicted shortages. Each match is scored on expiry rescue, distance and surplus depth, and checked against transport and cold-chain constraints.

### 4. Intelligent Procurement Planning
Generates purchase recommendations from consumption trends, available stock, inbound orders and supplier lead times, with order quantities rounded to pack size.

### 5. AI Decision Intelligence
Explains why a shortage may occur, which facilities are affected and which action reduces the risk. A plain-language AI Analyst answers questions such as "Why is Facility A at risk for Medicine X?"

### 6. "What-If" Simulator
Sliders for demand surge, supplier delay and maximum transfer distance recompute the whole analysis live.

### 7. Approval Workflow
An authorized approver can approve or reject each transfer proposal. Decisions are kept in an audit log, and transfer orders and the procurement plan can be exported as CSV.

### 8. Responsive Design
The website works on desktop computers, laptops, tablets and mobile devices.

### 9. Light and Dark Mode
Both display modes are included for comfort and usability.

## Reference Scenario

The platform includes the following stock levels as its featured case:

| | Facility A | Facility B | Facility C |
|---|:---:|:---:|:---:|
| Medicine X | 5 | 100 | 20 |
| Medicine Y | 80 | 10 | 15 |
| Medicine Z | 20 | 15 | 120 |

The analysis finds that Facility A may run out of Medicine X in about 4 days. Facility B has enough stock, and part of it may expire unused. The platform therefore proposes a transfer from Facility B to Facility A after checking donor reserve, distance, arrival time and cold-chain requirements.

The network also includes Facilities D and E and five more medicines (insulin, oxytocin, salbutamol, ceftriaxone and paracetamol) to demonstrate cold-chain rules, transport limits and orders already in transit.

## Technologies Used

- **HTML5** - structure and accessibility landmarks of the website.
- **CSS3** - styling, responsive layout and light/dark themes.
- **JavaScript** - forecasting engine, risk analysis, redistribution logic, charts and user interaction.

No external backend, database, library or network call is required.

## Project Structure

```
MediFlow/
│
├── Screenshots/
│   ├── one.png
│   ├── two.png
│   ├── three.png
│   └── placeholder.txt
│
├── index.html     (page structure)
├── styles.css     (themes and responsive layout)
├── data.js        (simulated network data)
├── engine.js      (forecasting, risk, FEFO, redistribution, procurement, explanations)
├── ui.js          (safe DOM helpers, charts, network map, CSV export)
├── app.js         (views and controller)
├── tests.html     (test runner page)
├── tests.js       (test suite)
│
└── README.md
```

## How to Run

### Method 1 - Open Directly
1. Download or clone the repository.
2. Extract the files if downloaded as a ZIP.
3. Open `index.html` in a web browser.

### Method 2 - Using GitHub
1. Open the project repository.
2. Select Code → Download ZIP.
3. Extract the ZIP file and open `index.html`.

No Node.js, database or server installation is required.

## How the Platform Works

```
Inventory + Consumption History + Expiry Dates
    ↓
Demand Forecast
    ↓
Stock-out Risk (days of cover, probability)
    ↓
Expiry Risk (FEFO)
    ↓
Surplus Donors matched to Shortage Facilities
    ↓
Constraint Checks (reserve, distance, arrival time, cold chain)
    ↓
Transfer Proposal for Approval
    ↓
Procurement Plan for Remaining Gaps
    ↓
Explanation of Why, Who and What to Do
```

Key calculations:

- **Forecast:** EWMA level blended with a 21-day regression, damped trend, weekday seasonality and an uncertainty band.
- **Risk level:** Critical, High, Medium or OK, based on stock-out timing against lead time, and on stock-out probability.
- **Reorder point:** lead-time demand + safety stock at a 95% service level.
- **Order-up-to level:** reorder point + a 14-day cycle of demand.
- **Transfer score:** 50% expiry rescue + 30% proximity + 20% surplus depth.

## Example Workflow

1. Open the MedFlow AI website.
2. In the Command Center, read the heatmap and the featured case.
3. See that Facility A is critical for Medicine X.
4. Open the Redistribution tab and review the proposed transfer from Facility B.
5. Check the constraint checks and the alternatives considered.
6. Enter an approver name and approve or reject the transfer.
7. Move the "Max transfer distance" slider down and watch transfers get rejected and procurement take over.
8. Move the "Demand surge" slider up and watch risks escalate.
9. Open the Procurement tab to review purchase recommendations.
10. Ask the AI Analyst: "Why is Facility A at risk for Medicine X?"

## Sustainability and Social Impact

MedFlow AI supports better use of healthcare resources and reduces avoidable medicine wastage.

The project is related to the following Sustainable Development Goals:

- **SDG 3 - Good Health and Well-being:** Helps keep essential medicines available when patients need them.
- **SDG 9 - Industry, Innovation and Infrastructure:** Applies data-driven decision support to healthcare supply chains.
- **SDG 12 - Responsible Consumption and Production:** Reduces expiry waste by moving stock to where it will be used.

## Validation

The platform includes an in-browser test suite. Open `tests.html` to run 24 automatic checks covering:

- Math functions (normal distribution, regression, stock projection, FEFO waste).
- The reference scenario (Facility A critical for Medicine X, Facility B a healthy donor, a transfer proposed from B to A).
- Rules that every transfer must follow: donor reserve kept, arrival before stock-out, distance limit respected, batch totals matching.
- Procurement quantities that are positive multiples of pack size.
- Scenario controls (demand surge, supplier delay, distance limit) and repeatable results.
- Security helpers: CSV formula-injection protection, safe DOM builder and hostile input handling.

## Security and Efficiency

- No `innerHTML` is used; all dynamic text is written safely with `textContent`.
- The DOM builder only allows approved attributes, so inline handlers and unsafe links are dropped.
- User input is length-limited, and stored data is validated before use.
- CSV exports neutralise spreadsheet formula injection.
- Forecasts are cached, slider changes are debounced and only the active tab is rendered.
- Accessibility features include keyboard-navigable tabs, a skip link, ARIA labels, a screen-reader live region and risk shown in text as well as colour.

## Methodology

MedFlow AI is a hackathon prototype built on simulated, deterministic data. The forecasting and recommendation logic is explainable statistics and optimisation rules rather than a black-box model, so every recommendation can be traced to its numbers.

The facilities, medicines, stock levels, distances and costs are simulated for demonstration. The platform should not be treated as a certified clinical or procurement system.

## Future Enhancements

- Integration with live hospital inventory systems.
- Machine-learning forecasting models trained on real consumption data.
- Real road distances and live transport availability.
- Alerts by SMS or email for critical stock-outs.
- User accounts, roles and permanent audit trails.
- Seasonal and outbreak-aware demand forecasting.
- Supplier performance and price comparison.
- Support for additional languages.

## Disclaimer

MedFlow AI is a prototype developed for a hackathon and for educational purposes. It uses simulated data, and its recommendations are decision support only. Any real deployment would need validated data, system integration and approval by authorized healthcare personnel.

## Project Purpose

The main objective of MedFlow AI is to make medicine supply visibility simple and actionable.

By predicting shortages, rescuing expiring stock and recommending safe redistribution, the project shows how a basic web application can help healthcare facilities prevent shortages instead of reacting after stock runs out.
