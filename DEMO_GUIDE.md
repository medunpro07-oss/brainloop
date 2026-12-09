# BrainLoop guided demonstration

BrainLoop is a local, offline EEG research prototype. Begin with synthetic recordings. Use the CHB-MIT workspace only when the research data and saved experiment are registered. Candidate detections, subjective feedback, and research evaluation are distinct steps.

## Start

From the repository root, run `.\scripts\setup.ps1`, then `.\scripts\start.ps1`. Open [BrainLoop on port 3000](http://127.0.0.1:3000). The shell should show **API connected** and **Research use only**. Open the recording context to see the current recording and active model.

## 1. Overview

Open **Guided demo** and select **Seed demo**. On an existing synthetic baseline, seeding reuses the saved model. Review the synthetic workflow separately from the event register, which counts all recordings.

## 2. Monitoring

Choose `synthetic_demo_adaptation` and the baseline model. Confirm the raw preview shows eight labelled channels. Select a replay speed and choose **Play replay**. Pause the display, then resume and let replay finish. Inspect the time cursor and dashed score threshold. Candidate intervals go to Event Review and are retained when replay restarts. The server keeps processing the recording when the display is paused.

## 3. Event Review

Select a synthetic event. Inspect the stored signal and score sequence and add patient feedback. Add clinician review to demonstrate how its label takes precedence. Open **Filters and demo feedback** and choose **Simulate demo feedback** to label remaining synthetic candidates from generator annotations. Annotation history records the source and training eligibility.

## 4. Adaptive Intelligence

Use **Train and evaluate** for an authorized synthetic-only training demonstration with eligible feedback. A previously evaluated candidate can demonstrate the rest of the workflow without a new training run. Compare the candidate with its parent on `synthetic_demo_evaluation`, check the gate, and manually promote a passing candidate. Roll back using **Roll back to baseline**. On a registered CHB-MIT database, inspect the separate primary result for `chb02_16+`. The saved real-data candidate fails because false alarms rise from 8 to 13 per hour.

## 5. BrainChat

Ask **“How many unreviewed events are there?”**, then open its sources. Ask **“How well did the personalized model perform?”**. Try a medication-advice request to demonstrate the safety response. The walkthrough uses the deterministic local provider.

## 6. Patient journal

Choose **New entry** and add a synthetic symptom, medication or sleep entry. Check the timeline and filter by entry type. An invalid sleep interval returns an error and keeps the current form values available for correction.
