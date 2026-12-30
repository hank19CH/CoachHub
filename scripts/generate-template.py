"""Builds public/templates/import-template.xlsx (needs openpyxl). Run from the repo root.

The headers must stay words that src/services/sheetImport/matchColumns.ts knows;
tests/sheetImport.test.ts imports the built file to check that.
"""
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

COLUMNS = [  # header, width, what to put in it
    ("Block", 16, "Name of the phase, such as GPP. Leave empty if there is only one."),
    ("Week", 8, "1, 2, 3… Use 1-4 when weeks 1 to 4 are the same."),
    ("Day", 12, "Monday, Tuesday… Use Mon/Thu when a session is done on both days."),
    ("Session", 22, "Name of the session, such as Speed or Lower body."),
    ("Section", 14, "Warm-up, Main, Accessories… Optional."),
    ("Order", 8, "Only needed for supersets: A1 and A2 are done together."),
    ("Exercise", 30, "One exercise per row. This is the only column you must fill in."),
    ("Sets", 8, "3, or 3-4."),
    ("Reps", 10, "8, 8-10, 6 each side, max."),
    ("Load", 12, "Write the unit: 75%, 100 kg, 225 lb or RPE 8."),
    ("Distance", 11, "Write the unit: 30 m, 1.5 km, 100 yd."),
    ("Time", 10, "How long the work lasts: 45 s, 2 min, 1:30."),
    ("Target time", 12, "A time to aim for: 7.20 s, 1:52."),
    ("Rest", 10, "90 s, 3 min, walk back."),
    ("RPE", 7, "1 to 10."),
    ("Tempo", 9, "3010."),
    ("Notes", 44, "Cues and anything else the athlete should read."),
]
E = [  # Block, Week, Day, Session, Section, Order, Exercise, Sets, Reps, Load, Distance, Time, Target, Rest, RPE, Tempo, Notes
    ["GPP", "1", "Monday", "Speed", "Warm-up", "", "A-skip", "2", "", "", "20 m", "", "", "walk back", "", "", "Tall hips"],
    ["", "", "", "", "Main", "", "Sprint from blocks", "4", "1", "95%", "30 m", "", "", "4 min", "", "", "Full recovery"],
    ["", "", "Thursday", "Lower body", "Main", "", "Back squat", "4", "6", "75%", "", "", "", "3 min", "", "3010", ""],
    ["", "", "", "", "Accessories", "A1", "Split squat", "3", "8 each side", "20 kg", "", "", "", "", "8", "", ""],
    ["", "", "", "", "", "A2", "Side plank", "3", "", "", "", "45 s", "", "60 s", "", "", "Each side"],
    ["", "2", "Monday", "Speed", "Main", "", "Sprint from blocks", "5", "1", "95%", "30 m", "", "", "4 min", "", "", ""],
    ["", "", "Thursday", "Lower body", "Main", "", "Back squat", "4", "5", "80%", "", "", "", "3 min", "", "3010", ""],
]
PURPLE = PatternFill("solid", fgColor="5B21B6")


def table(ws, rows, blank=0):
    ws.append([c[0] for c in COLUMNS])
    for cell, (_, width, _) in zip(ws[1], COLUMNS):
        cell.font, cell.fill = Font(bold=True, color="FFFFFF"), PURPLE
        cell.alignment = Alignment(vertical="center")
        ws.column_dimensions[cell.column_letter].width = width
    ws.row_dimensions[1].height = 24
    for row in rows:
        ws.append([v or None for v in row])
    # Text format stops Excel turning reps like 8-10 into a date
    for row in ws.iter_rows(min_row=2, max_row=1 + len(rows) + blank, max_col=len(COLUMNS)):
        for cell in row:
            cell.number_format = "@"
    ws.freeze_panes = "A2"


wb = Workbook()
program = wb.active
program.title = "Program"
table(program, [], blank=600)
days = DataValidation(type="list", allow_blank=True, showErrorMessage=False,
                      formula1='"Monday,Tuesday,Wednesday,Thursday,Friday,Saturday,Sunday"')
program.add_data_validation(days)
days.add("C2:C601")

table(wb.create_sheet("Example"), E)

guide = wb.create_sheet("How to fill it in")
guide.column_dimensions["A"].width, guide.column_dimensions["B"].width = 16, 90
for line in [
    ("Fill in the Program tab, one exercise per row, then upload this file to CoachHub. The Example tab is not imported.", None),
    ("Leave Block, Week, Day, Session and Section empty when they are the same as the row above.", None),
    ("Delete columns you don't need, or add your own: you choose what each one means when you upload.", None),
    (None, None),
]:
    guide.append(line)
guide.append(["Column", "What to put in it"])
for cell in guide[5]:
    cell.font, cell.fill = Font(bold=True, color="FFFFFF"), PURPLE
for header, _, help_text in COLUMNS:
    guide.append([header, help_text])
wb.save("public/templates/import-template.xlsx")
