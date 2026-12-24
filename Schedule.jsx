import React, { useState } from "react";
import { days, roles } from "./data";
import { PeoplePicker } from "./controls";

export function classTime(batch, day) {
  return batch?.day_times?.[day] || batch?.time;
}

export function scheduleLabel(batch) {
  if (!batch) return "";
  if (!batch.day_times) return batch.time;
  return batch.days.map((day) => day + " " + classTime(batch, day)).join(" · ");
}

export function Schedule({ batch }) {
  const [selected, select] = useState(batch.days || []);
  const [custom, customize] = useState(!!batch.day_times);
  const [common, setCommon] = useState(batch.time || "");
  const [times, setTimes] = useState(batch.day_times || {});
  return (
    <fieldset className="classSchedule">
      <legend>Training days</legend>
      <div className="weekdayChoices">
        {days.map((day) => (
          <label key={day}>
            <input
              type="checkbox"
              name="days"
              value={day}
              checked={selected.includes(day)}
              onChange={(e) =>
                select(
                  e.target.checked
                    ? [...selected, day]
                    : selected.filter((d) => d !== day),
                )
              }
            />
            {day}
          </label>
        ))}
      </div>
      <label className="customSchedule">
        <input
          type="checkbox"
          role="switch"
          name="custom"
          checked={custom}
          onChange={(e) => customize(e.target.checked)}
        />
        Different times by day
      </label>
      {custom ? (
        <>
          {!selected.length && <p>Select training days to set their times.</p>}
          {days
            .filter((d) => selected.includes(d))
            .map((day) => (
              <label key={day} className="weekdayTime">
                {day}
                <input
                  type="time"
                  name={"time-" + day}
                  required
                  value={times[day] ?? common}
                  onChange={(e) =>
                    setTimes({ ...times, [day]: e.target.value })
                  }
                />
              </label>
            ))}
        </>
      ) : (
        <label>
          Class time
          <input
            name="time"
            type="time"
            required
            value={common}
            onChange={(e) => setCommon(e.target.value)}
          />
        </label>
      )}
    </fieldset>
  );
}

export function Audience({ u, branches, batches, users }) {
  const main = u.role === 0,
    master = u.role === 2;
  const [choice, choose] = useState(master ? "assigned" : "everyone");
  const people = users
    .filter(
      (person) =>
        person.id !== u.id &&
        person.active &&
        !person.archived &&
        (main ||
          (person.branch === u.branch &&
            (master
              ? person.role === 3 && batches.some((b) => b.id === person.batch)
              : [2, 3].includes(person.role)))),
    )
    .map((person) => ({
      ...person,
      detail: [
        roles[person.role],
        main && branches.find((b) => b.id === person.branch)?.name,
      ]
        .filter(Boolean)
        .join(" · "),
    }));
  return (
    <>
      <label>
        Audience
        <select
          name="audience"
          value={choice}
          onChange={(e) => choose(e.target.value)}
        >
          {master ? (
            <>
              <option value="assigned">Students</option>
              <option value="batch">Batch</option>
            </>
          ) : (
            <>
              <option value="everyone">
                {main ? "All dojos" : "Everyone"}
              </option>
              {main && <option value="branch">Dojo</option>}
              <option value="masters">Masters</option>
              <option value="students">Students</option>
            </>
          )}
          <option value="person">Specify</option>
        </select>
      </label>
      {choice === "person" && (
        <PeoplePicker field="recipient" label="Recipients" choices={people} />
      )}
      {["branch", "batch"].includes(choice) && (
        <label>
          {master ? "Batch" : "Dojo"}
          <select name="target" required defaultValue="">
            <option value="">Choose {master ? "a batch" : "a dojo"}</option>
            {(master ? batches : branches).map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  );
}
