create table public.curriculum_categories (
 id uuid primary key default gen_random_uuid(), title text not null unique,
 created_at timestamptz not null default now()
);
alter table public.curriculum_categories enable row level security;
revoke all on public.curriculum_categories from public,anon,authenticated;
grant select,insert,update,delete on public.curriculum_categories to authenticated;
create policy read_categories on public.curriculum_categories for select to authenticated using (public.active_student());
create policy manage_categories on public.curriculum_categories to authenticated using (public.has_content_role('admin')) with check (public.has_content_role('admin'));
create trigger audit_categories after insert or update or delete on public.curriculum_categories for each row execute function public.log_content_change();
alter table public.batch_topics add column category_id uuid references public.curriculum_categories(id);
create index batch_category_idx on public.batch_topics(category_id);
update public.batches set title='Programming Logic & Fundamentals',description='Objective questions on languages, algorithms and debugging. Write and run programs in Coding Arena.' where slug='coding';

do $$
declare r record; item text; bid uuid; tid uuid; cid uuid; qid uuid; label text; flip boolean:=false;
begin
 for r in select * from (values
 ('aptitude','Quantitative Aptitude',array['Number systems','HCF and LCM','Simplification','Percentages','Profit, loss and discount','Ratio and proportion','Averages','Ages','Time and work','Pipes and cisterns','Time, speed and distance','Trains','Boats and streams','Simple and compound interest','Mixtures and alligation','Permutations and combinations','Probability','Mensuration','Algebra','Geometry','Progressions']),
 ('aptitude','Logical and Analytical Reasoning',array['Number series','Alphabet series','Coding and decoding','Blood relations','Directions','Seating arrangements','Puzzles','Syllogisms','Statements and conclusions','Analogies','Clocks and calendars','Data sufficiency','Critical reasoning','Decision making']),
 ('aptitude','Data Interpretation',array['Tables','Pie charts','Bar graphs','Line graphs','Mixed charts','Caselets','Data comparison','Percentage and ratio analysis']),
 ('aptitude','Non-verbal Reasoning',array['Figure series','Mirror and water images','Paper folding and cutting','Embedded figures','Pattern completion','Cubes and dice','Visual analogies','Spatial reasoning']),
 ('aptitude','Verbal Ability',array['Vocabulary','Synonyms and antonyms','Sentence completion','Para jumbles','Reading comprehension','Cloze tests','Sentence correction','Verbal reasoning']),
 ('coding','Programming Logic & Fundamentals',array['Programming fundamentals','C','C++','Java','Python','JavaScript','Pseudocode','Output prediction','Error detection','Debugging','Operators','Loops','Arrays','Strings','Recursion','Data structures','Algorithms','Time and space complexity','Object-oriented programming','Computer fundamentals']),
 ('technical-fundamentals','Technical Fundamentals',array['DBMS','SQL','Operating systems','Networking','Software engineering','Computer architecture','Cloud computing','Cybersecurity','Web technology','AI and machine learning fundamentals'])
 ) g(batch,category,items) loop
  select id into strict bid from public.batches where slug=r.batch;
  insert into public.curriculum_categories(title) values(r.category) returning id into cid;
  foreach item in array r.items loop
   select t.id into tid from public.topics t join public.batch_topics bt on bt.topic_id=t.id where bt.batch_id=bid and lower(trim(t.title))=lower(item) order by bt.topic_order limit 1;
   if tid is null then
    label:=r.batch||'-'||trim(both '-' from regexp_replace(lower(replace(item,'++',' plus plus')),'[^a-z0-9]+','-','g'));
    if exists(select from public.topics where slug=label) then label:=label||'-'||cid; end if;
    insert into public.topics(slug,title,category,is_published) values(label,item,r.category,true) returning id into tid;
    insert into public.batch_topics(batch_id,topic_id,category_id,topic_order)
      select bid,tid,cid,coalesce(max(topic_order),0)+1 from public.batch_topics where batch_id=bid;
   else
    update public.batch_topics set category_id=cid where batch_id=bid and topic_id=tid;
   end if;
  end loop;
 end loop;

 for r in select * from (values
  ('Number systems','What is the remainder when 347 is divided by 9?','{}','5','4','38 × 9 = 342, leaving 5.'),
 ('HCF and LCM','Two lights flash every 12 and 18 seconds. When do they next flash together?','{}','36 seconds','72 seconds','The least common multiple of 12 and 18 is 36.'),
 ('Simplification','Evaluate 36 ÷ (3 + 3) × 2.','{}','12','3','Evaluate the brackets and then work from left to right.'),
 ('Percentages','A group grows from 80 to 100. What is the percentage increase?','{}','25%','20%','Divide the gain of 20 by the starting 80.'),
 ('Profit, loss and discount','A shop buys a bag for 400 and sells it at 10% off 500. What profit does it earn?','{}','50','100','The sale price is 450.'),
 ('Ratio and proportion','Divide 56 seats in a 3 to 5 ratio. How many are in the smaller group?','{}','21','24','Each of the eight shares contains seven seats.'),
 ('Averages','What is the mean of 9, 12 and 18?','{}','13','12','The sum of 39 divided by three gives 13.'),
 ('Ages','Asha is twice as old as Nora. Their ages add to 36. How old is Nora?','{}','12','18','Three equal age units add to 36.'),
 ('Time and work','One team takes 6 days and another 12 for the same job. How long together at constant rates?','{}','4 days','9 days','Their rates add to one quarter per day.'),
 ('Pipes and cisterns','A pipe fills 15 litres per minute while a drain removes 5. How long to fill an empty 100-litre tank?','{}','10 minutes','5 minutes','The net rate is 10 litres per minute.'),
 ('Time, speed and distance','How far does a bus travel in 45 minutes at 60 km/h?','{}','45 km','80 km','Multiply 60 by three quarters of an hour.'),
 ('Trains','A 120 m train passes a pole at 20 m/s. How long does the train take to clear it?','{}','6 seconds','12 seconds','Only the length of the train must pass the pole.'),
 ('Boats and streams','Downstream speed is 15 km/h and upstream speed is 9 km/h. Find the current speed.','{}','3 km/h','6 km/h','The speed difference is twice the current speed.'),
 ('Simple and compound interest','At 10% annual interest on 1000 for two years, how much extra does annual compounding earn over simple interest?','{}','10','20','Compounding earns 210 and simple interest earns 200.'),
 ('Mixtures and alligation','Mix equal volumes of 20% and 40% juice. Find the concentration.','{}','30%','60%','Equal volumes give the arithmetic mean.'),
 ('Permutations and combinations','How many distinct pairs can a group of five choose?','{}','10','20','Five times four counts every unordered pair twice.'),
 ('Probability','A bag contains three red and two blue tokens. What is the probability of drawing blue at random?','{}','2/5','2/3','Two out of five equally likely tokens are blue.'),
 ('Mensuration','A rectangle has sides 7 cm and 4 cm. Find its perimeter.','{}','22 cm','28 cm','Add the side lengths and double the sum.'),
 ('Algebra','Solve 3x + 4 = 19.','{}','5','7','Subtract four and divide by three.'),
 ('Geometry','A triangle has angles of 45 and 65 degrees. Find the third angle.','{}','70 degrees','80 degrees','The interior angles add to 180 degrees.'),
 ('Progressions','Find the tenth term of 4, 7, 10, ... with constant difference.','{}','31','34','Add nine steps of three to four.'),
 ('Number series','Each step doubles and adds one. What follows 2, 5, 11, 23?','{}','47','46','Double 23 then add one.'),
 ('Alphabet series','Move three letters forward each time. What follows B, E, H?','{}','K','J','H is the eighth letter and K is the eleventh.'),
 ('Coding and decoding','Each letter becomes the next letter. How is MAP encoded?','{}','NBQ','NBR','M becomes N, A becomes B and P becomes Q.'),
 ('Blood relations','My only sibling has a daughter. Who is she to me?','{}','Niece','Cousin','A sibling’s daughter is a niece.'),
 ('Directions','You face north, turn right and then turn 180 degrees. Which way do you face?','{}','West','South','A right turn faces east and a half turn reverses it.'),
 ('Seating arrangements','A, B and C occupy three seats. B sits between A and C. A sits on the left. Who sits on the right?','{}','C','B','Only C can occupy the last seat.'),
 ('Puzzles','A blue box is heavier than red. Green is lighter than red. Which is lightest?','{}','Green','Blue','The order is blue, red, green from heaviest to lightest.'),
 ('Syllogisms','All orchids are plants. All plants need water. Must orchids need water under these premises?','{}','Yes','No','Both universal statements apply in sequence.'),
 ('Statements and conclusions','Only registered guests may enter. Ali entered following this rule. What follows?','{}','Ali registered','Every registered guest entered','Registration is necessary for entry.'),
 ('Analogies','Compass is to direction as thermometer is to what?','{}','Temperature','Weight','Both instruments indicate the named property.'),
 ('Clocks and calendars','What is the smaller angle between the hands at 3 o’clock?','{}','90 degrees','60 degrees','Three hour marks span one quarter of the dial.'),
 ('Data sufficiency','To find x, is knowing x + y = 10 alone sufficient?','{}','No','Yes','Many pairs share that sum.'),
 ('Critical reasoning','A shorter queue appeared after a second desk opened. What would strengthen a causal explanation?','{}','Similar arrival rates on both days','A new wall colour','Comparable demand helps isolate the effect of the desk.'),
 ('Decision making','Two tasks take equal time. Only task A blocks the next team. Which should go first to minimise their wait?','{}','A','B','Completing A releases the dependency.'),
 ('Pie charts','The circle represents 120 invitations. How many are in the shaded sector?','{"pie":25}','30','40','A quarter of 120 is 30.'),
 ('Line graphs','Which interval shows the greatest increase?','{"line":[10,12,20]}','Day 2 to day 3','Day 1 to day 2','The increases are 8 and 2.'),
 ('Mixed charts','The bars show applicants. The table shows selected candidates. Which group had a higher selection rate?','{"bars":[["East",40],["West",80]],"table":[["Team","Selected"],["East",20],["West",20]]}','East','West','East selected half, compared with a quarter in West.'),
 ('Caselets','A team packed 18 kits before lunch and twice that number after lunch. How many in all?','{}','54','36','Add 18 and 36.'),
 ('Data comparison','Which channel grew more in absolute terms?','{"table":[["Channel","Before","After"],["Web",25,45],["Store",60,75]]}','Web','Store','Web gained 20 and Store gained 15.'),
 ('Percentage and ratio analysis','A class has a 2 to 3 ratio of commuters to residents. What percentage commute?','{}','40%','60%','Two of the five shares commute.'),
 ('Mirror and water images','Reflect the arrow in a vertical mirror. Which way does it point?','{"figures":["→","│","?"]}','Left','Right','A vertical mirror reverses left and right.'),
 ('Paper folding and cutting','A sheet is folded in half once. A hole is punched through both layers away from the fold. How many holes after unfolding?','{}','2','1','Each layer receives one hole.'),
 ('Embedded figures','Which shape appears entirely inside the outer square?','{"diagram":"triangle"}','Triangle','Circle','The inner outline has three straight sides.'),
 ('Pattern completion','Which symbol completes the alternating pattern?','{"figures":["●","◆","●","◆","●","?"]}','Diamond','Circle','Every second position is a diamond.'),
 ('Cubes and dice','A painted cube is cut into 27 equal cubes. How many smaller cubes have paint on three faces?','{}','8','6','Only the eight corners have three exposed faces.'),
 ('Visual analogies','Apply the same clockwise quarter turn as the first pair. Which direction replaces the question mark?','{"figures":["↑","⇒","→","·","↓","⇒","?"]}','Left','Right','A clockwise quarter turn takes down to left.'),
 ('Spatial reasoning','Rotate the arrow by half a turn. Which direction does it face?','{"figures":["↑"]}','Down','Right','Half a turn reverses the direction.'),
 ('Vocabulary','Which word means brief and clear?','{}','Concise','Lengthy','Concise writing uses few words without losing meaning.'),
 ('Synonyms and antonyms','Choose an antonym of scarce.','{}','Abundant','Rare','Abundant means available in large amounts.'),
 ('Sentence completion','If the train arrives early, we ___ time for breakfast.','{}','will have','had','Use the future form in the main clause here.'),
 ('Para jumbles','Order the steps. A Send the draft. B Write the draft. C Receive feedback on the sent draft.','{}','B A C','A C B','Writing precedes sending and feedback follows delivery.'),
 ('Cloze tests','Maya saved a local copy. ___, she could work during the outage.','{}','As a result','Nevertheless','The second sentence describes a consequence.'),
 ('Sentence correction','Choose the correct sentence.','{}','She does not agree.','She does not agrees.','The auxiliary carries the agreement marker.'),
 ('Verbal reasoning','Every report needs approval. This document needs approval. Is it necessarily a report?','{}','No','Yes','Other documents might also require approval.'),
 ('Programming fundamentals','What is a variable used for?','{}','Storing a value','Sorting a list automatically','A variable names a value or storage location.'),
 ('C','What does the integer division produce in C?','{"code":"int n = 5 / 2;"}','2','2.5','Integer division truncates toward zero.'),
 ('C++','Which C++ container is a resizable contiguous sequence?','{}','std::vector<int>','std::list<int>','A vector stores integers contiguously.'),
 ('Java','Which Java type can directly store true or false?','{}','boolean','int','Java separates booleans from integers.'),
 ('JavaScript','What does the JavaScript expression return?','{"code":"typeof \"42\""}','string','number','The typeof operator reports the type of its operand.'),
 ('Pseudocode','What is x after these instructions?','{"code":"x = 2\nx = x + 3\nx = x * 2"}','10','7','Add three before doubling.'),
 ('Output prediction','What is printed by this Python snippet?','{"code":"print(2 ** 3)"}','8','6','Exponentiation raises two to the third power.'),
 ('Error detection','Which line reads beyond the end of this Python list?','{"code":"items = [7, 9]\nprint(items[2])"}','Line 2','Line 1','Only indices zero and one exist.'),
 ('Debugging','Which step helps isolate an intermittent bug?','{}','Record the inputs that trigger it','Change several unrelated modules','A reproducible input lets you test each fix.'),
 ('Operators','What is 17 modulo 5?','{}','2','3','The remainder after subtracting 15 is two.'),
 ('Loops','How many times does this Python loop print?','{"code":"for i in range(1, 4):\n    print(i)"}','3','4','The range contains one, two and three.'),
 ('Arrays','Which index identifies the last item in a zero-based array of size 8?','{}','7','8','Subtract one from the length.'),
 ('Strings','How many characters are in the string “data lab” including the space?','{}','8','7','Count four letters, a space and three letters.'),
 ('Recursion','What stops a recursive function from making another recursive call?','{}','A base case','A larger input','A base case returns without recurring.'),
 ('Data structures','Which structure removes the most recently pushed item first?','{}','Stack','Queue','A stack follows last in, first out.'),
 ('Algorithms','Which property does ordinary binary search require of the array?','{}','Sorted order','Distinct values','Ordering lets it discard half the remaining range.'),
 ('Time and space complexity','How many extra array slots does a full copy of n integers require?','{}','Θ(n)','Θ(1)','Every input element needs a corresponding output slot.'),
 ('Object-oriented programming','Which concept groups data and related methods behind an interface?','{}','Encapsulation','Iteration','Encapsulation controls access to internal state.'),
 ('Computer fundamentals','Which usually loses its contents when power is removed?','{}','DRAM','Flash storage','Dynamic RAM is volatile.'),
 ('DBMS','Which constraint uniquely identifies each row and disallows nulls?','{}','Primary key','Foreign key','A primary key requires a unique non-null identifier.'),
 ('Operating systems','What does a scheduler select from the ready queue?','{}','The next task to run','A network address','CPU scheduling assigns processor time.'),
 ('Networking','Which system resolves a host name to an IP address?','{}','DNS','SMTP','DNS stores address records for names.'),
 ('Software engineering','Which test checks that a fixed defect stays fixed?','{}','Regression test','Visual design review','A regression test repeats the scenario that previously failed.'),
 ('Computer architecture','Why place a cache near a processor?','{}','Reduce average memory access time','Increase monitor resolution','Frequently used data can be accessed locally.'),
 ('Cloud computing','What is horizontal scaling?','{}','Adding more instances','Adding memory to one instance','Horizontal scaling increases the number of units.'),
 ('Cybersecurity','A colleague requests your login code by chat. What should you do?','{}','Decline and report the request','Forward the code','Login codes should stay private.'),
 ('Web technology','Which HTML element creates a hyperlink when given an href?','{}','<a>','<p>','The anchor element links to a destination.'),
 ('AI and machine learning fundamentals','Why reserve a test set before training?','{}','Estimate performance on unseen examples','Increase the training sample count','Held-out examples help measure generalisation.'),
 ('Bar graphs','How many more offers did Team C receive than Team A?','{"bars":[["Team A",12],["Team B",16],["Team C",21]]}','9','7','Subtract 12 from 21.'),
 ('Figure series','Which shape follows the repeating block?','{"figures":["●","▲","■","●","▲","?"]}','Square','Circle','The block repeats every three positions.'),
 ('Tables','Which campus has the better selection rate?','{"table":[["Campus","Selected","Applied"],["Lake","15","30"],["Hill","20","50"]]}','Lake','Hill','One half exceeds two fifths.'),
 ('Python','What is printed?','{"code":"total = 0\nfor n in range(4):\n    total += n\nprint(total)"}','6','10','The upper bound 4 is excluded.'),
 ('SQL','Which clause filters grouped results?','{}','HAVING','WHERE','WHERE filters input rows before grouping.'),
 ('Reading comprehension','Who owns the handover?','{"passage":"Leena owns the handover. Ravi performs the final check before she sends the file."}','Leena','Ravi','The first sentence assigns ownership and the second identifies the reviewer.'),
 ('Reading comprehension','Who performs the final check?','{"passage":"Leena owns the handover. Ravi performs the final check before she sends the file."}','Ravi','Leena','The first sentence assigns ownership and the second identifies the reviewer.')
 ) s(topic,prompt,media,correct,distractor,reason) loop
  select bt.topic_id into strict tid from public.batch_topics bt join public.topics t on t.id=bt.topic_id
    where bt.category_id is not null and lower(t.title)=lower(r.topic);
  insert into public.questions(topic_id,statement,instructions,question_type,difficulty,explanation,source,verification_status)
    values(tid,r.prompt,case when r.media<>'{}' then 'studio:'||r.media end,'mcq','easy',r.reason,'Original pilot exercises','verified') returning id into qid;
  insert into public.question_options(question_id,option_key,option_text,display_order) values(qid,'A',case when flip then r.distractor else r.correct end,1),(qid,'B',case when flip then r.correct else r.distractor end,2);
  insert into public.question_answer_keys(question_id,answer_config) values(qid,jsonb_build_object('option_key',case when flip then 'B' else 'A' end));
  flip:=not flip;
  update public.questions set is_published=true where id=qid;
 end loop;
end $$;
